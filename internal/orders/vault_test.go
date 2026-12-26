package orders

import (
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"opdeals/internal/logx"
)

// Um orders.json de antes do cofre abre sem erro e sem pedido guardado.
func TestVaultOldFileLoads(t *testing.T) {
	path := filepath.Join(t.TempDir(), "orders.json")
	old := `[{"id":"a1","number":7,"status":"paid","lines":[{"sku":"x","qty":1,"unitBRL":10}],"createdAt":"2026-11-01T10:00:00Z","paidAt":"2026-11-01T10:05:00Z"}]`
	if err := os.WriteFile(path, []byte(old), 0o644); err != nil {
		t.Fatal(err)
	}
	s := NewStore(path, logx.New(io.Discard))
	all, err := s.List()
	if err != nil {
		t.Fatal(err)
	}
	if len(all) != 1 || all[0].Vault != nil || all[0].VaultShip != nil || all[0].Kept() {
		t.Fatalf("pedido antigo = %+v", all)
	}
	if _, err := s.Update("a1", func(o *Order) { o.Notes = "x" }); err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	for _, key := range []string{`"vault"`, `"vaultShip"`} {
		if strings.Contains(string(raw), key) {
			t.Fatalf("o arquivo ganhou %s sem pedido no cofre", key)
		}
	}
}

func TestVaultManualTransitions(t *testing.T) {
	now := time.Now()
	kept := Order{Status: StatusVault, PaidAt: now, Vault: &Vault{Until: now.AddDate(0, 0, 60)}}
	for _, to := range []Status{StatusPaid, StatusShipped} {
		if err := CanSetStatus(kept, to, now); !errors.Is(err, ErrTransition) {
			t.Errorf("guardado → %s: %v, quer recusa", to, err)
		}
	}
	for _, to := range []Status{StatusDelivered, StatusRefunded} {
		if err := CanSetStatus(kept, to, now); err != nil {
			t.Errorf("guardado → %s: %v", to, err)
		}
	}
	plain := Order{Status: StatusRefunded, PaidAt: now}
	if err := CanSetStatus(plain, StatusVault, now); !errors.Is(err, ErrTransition) {
		t.Fatalf("pedido comum não entra no cofre pelo painel: %v", err)
	}
	refunded := Order{Status: StatusRefunded, PaidAt: now, Vault: &Vault{}}
	if err := CanSetStatus(refunded, StatusVault, now); err != nil {
		t.Fatalf("estorno desfeito volta ao cofre: %v", err)
	}

	// Retirada na loja: entregue tira o pedido do cofre.
	o := kept
	v := *kept.Vault
	o.Vault = &v
	if err := SetStatus(&o, StatusDelivered, now); err != nil {
		t.Fatal(err)
	}
	if o.Kept() || o.Vault.ReleasedAt.IsZero() || o.DeliveredAt.IsZero() {
		t.Fatalf("retirada = %+v %+v", o, o.Vault)
	}
}

func TestVaultIsLive(t *testing.T) {
	if !StatusVault.Live() {
		t.Fatal("pedido guardado é um pedido vivo (pago)")
	}
}
