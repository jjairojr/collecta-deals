package api

import (
	"encoding/json"
	"net/http"
	"os"
	"strings"
	"testing"

	"opdeals/internal/orders"
	"opdeals/internal/shipping"
)

// G1087: compra para o cofre cuja baixa no estoque fica pendente (G679). O pedido só
// entra no cofre quando o aviso repetido do Mercado Pago grava a baixa; antes disso o
// cliente não consegue pedir o envio, então o frete do cofre (settleVaultShip) não
// alcança o pedido. Depois, o envio pago libera o cofre uma vez só. Carrinho, pedidos e
// pagamentos inventados.

// vaultOrder cria a compra com "Guardar no meu cofre", ainda sem pagar.
func vaultOrder(t *testing.T, f *vaultFixture, lines ...map[string]interface{}) orders.Order {
	t.Helper()
	body := validOrderBody(1, 0)
	body["lines"] = lines
	body["collectaUserId"] = vaultUser
	body["shipping"] = map[string]interface{}{"serviceID": shipping.VaultServiceID, "priceBRL": 0}
	rec := f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders())
	if rec.Code != http.StatusOK {
		t.Fatalf("compra no cofre: %d %s", rec.Code, rec.Body)
	}
	var out struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	return mustGet(t, f, out.ID)
}

func shipID(t *testing.T, f *vaultFixture, number int) string {
	t.Helper()
	rec := f.ship(t, []int{number}, 17, 12)
	if rec.Code != http.StatusOK {
		t.Fatalf("enviar: %d %s", rec.Code, rec.Body)
	}
	var out struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	return out.ID
}

func TestG1087VaultBuyWaitsForStockThenShipsOnce(t *testing.T) {
	for name, mode := range map[string]os.FileMode{"não grava": 0o500, "não lê": 0} {
		t.Run(name, func(t *testing.T) {
			f := vaultServer(t)
			splitFiles(t, f.checkoutFixture)
			o := vaultOrder(t, f, vaultLine(f.zoroSKU, 1, 8000))
			const payID = 7001
			f.put(o, payID, "approved")
			fix := jam(t, folderOf(f.store), mode)
			f.notice(t, payID, http.StatusInternalServerError)
			f.notice(t, payID, http.StatusInternalServerError)
			fix()

			// Baixa pendente: pago e marcado, mas fora do cofre.
			got := mustGet(t, f, o.ID)
			if got.StockPending == nil || got.StockPending.Tries != 2 || got.Status != orders.StatusPending || !got.Vault.Until.IsZero() {
				t.Fatalf("pedido = %s, marca %+v, cofre %+v", got.Status, got.StockPending, got.Vault)
			}
			if n := unitsSold(t, f.store); n != 0 {
				t.Fatalf("unidades vendidas antes da baixa = %d", n)
			}
			if v := f.vault(t); len(v.Orders) != 0 || v.PendingShip != nil {
				t.Fatalf("o pedido com baixa pendente apareceu no cofre: %+v", v)
			}
			if rec := f.ship(t, []int{o.Number}, 17, 12); rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), "cofre_vazio") {
				t.Fatalf("envio do pedido com baixa pendente: %d %s", rec.Code, rec.Body)
			}
			if err := orders.CanSetStatus(got, orders.StatusVault, got.UpdatedAt); err == nil {
				t.Fatal("o painel põe no cofre o pedido com baixa pendente")
			}

			// O aviso repetido grava a baixa: o pedido entra no cofre, com a unidade vendida uma vez.
			f.notice(t, payID, http.StatusOK)
			kept := mustGet(t, f, o.ID)
			if kept.Status != orders.StatusVault || kept.StockPending != nil || kept.PaidAt.IsZero() || kept.Vault.Until.IsZero() || !kept.Kept() {
				t.Fatalf("depois da baixa = %s, marca %+v, cofre %+v", kept.Status, kept.StockPending, kept.Vault)
			}
			if n := unitsSold(t, f.store); n != 1 {
				t.Fatalf("unidades vendidas = %d, esperado 1", n)
			}
			f.notice(t, payID, http.StatusOK)
			if again := mustGet(t, f, o.ID); again.Status != orders.StatusVault || !again.Vault.Until.Equal(kept.Vault.Until) || again.Notes != kept.Notes || unitsSold(t, f.store) != 1 {
				t.Fatalf("o aviso de novo mudou o pedido: %s, cofre %+v, notas %q", again.Status, again.Vault, again.Notes)
			}

			// O frete pago libera o cofre; o aviso repetido do frete não libera de novo.
			freightID := shipID(t, f, o.Number)
			freight := mustGet(t, f, freightID)
			const shipPay = 7002
			f.put(freight, shipPay, "approved")
			f.notice(t, shipPay, http.StatusOK)
			base := mustGet(t, f, o.ID)
			paid := mustGet(t, f, freightID)
			if base.Status != orders.StatusPaid || base.Kept() || base.Vault.ShipOrder != o.Number || paid.Shipping.JoinOrder != o.Number {
				t.Fatalf("frete pago: base %s cofre %+v, frete %+v", base.Status, base.Vault, paid.Shipping)
			}
			f.notice(t, shipPay, http.StatusOK)
			base2 := mustGet(t, f, o.ID)
			paid2 := mustGet(t, f, freightID)
			if !base2.Vault.ReleasedAt.Equal(base.Vault.ReleasedAt) || base2.Notes != base.Notes || paid2.Notes != paid.Notes || paid2.Shipping != paid.Shipping {
				t.Fatalf("o aviso repetido do frete liberou de novo: base %+v %q, frete %q", base2.Vault, base2.Notes, paid2.Notes)
			}
			if n := unitsSold(t, f.store); n != 1 {
				t.Fatalf("unidades vendidas depois do envio = %d, esperado 1", n)
			}
		})
	}
}

// O pedido do frete não tem linhas: a baixa das cartas já foi gravada na compra. Com o
// estoque travado, o frete pago libera o cofre na hora, sem baixa pendente.
func TestG1087VaultFreightDoesNotTouchStock(t *testing.T) {
	f := vaultServer(t)
	splitFiles(t, f.checkoutFixture)
	kept := f.buy(t, vaultLine(f.zoroSKU, 1, 8000))
	if kept.Status != orders.StatusVault {
		t.Fatalf("compra no cofre = %s", kept.Status)
	}
	freightID := shipID(t, f, kept.Number)
	f.put(mustGet(t, f, freightID), 7003, "approved")
	jam(t, folderOf(f.store), 0)
	f.notice(t, 7003, http.StatusOK)
	paid := mustGet(t, f, freightID)
	if paid.StockPending != nil || paid.Status != orders.StatusPaid || mustGet(t, f, kept.ID).Kept() {
		t.Fatalf("frete = %s, marca %+v", paid.Status, paid.StockPending)
	}
}
