package api

import (
	"context"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"testing"
	"time"

	"opdeals/internal/game"
	"opdeals/internal/logx"
	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
	"opdeals/internal/trades"
)

// Lote 211, parte B (G679): pagamento aprovado cuja baixa no estoque não grava. O pedido
// espera marcado, ninguém paga de novo e cada unidade sai uma vez só.

const lateCheck = 45 * time.Minute

// splitFiles guarda os pedidos em outra pasta, para travar só o estoque.
func splitFiles(t *testing.T, f *checkoutFixture) *checkoutFixture {
	t.Helper()
	if os.Geteuid() == 0 {
		t.Skip("root grava em pasta travada")
	}
	f.s.Checkout.Orders = orders.NewStore(filepath.Join(t.TempDir(), "orders.json"), logx.New(io.Discard))
	return f
}

func folderOf(store any) string {
	return filepath.Dir(reflect.ValueOf(store).Elem().FieldByName("path").String())
}

// jam deixa a pasta só para leitura (0o500) ou nem isso (0), até o fix.
func jam(t *testing.T, dir string, mode os.FileMode) (fix func()) {
	t.Helper()
	if err := os.Chmod(dir, mode); err != nil {
		t.Fatal(err)
	}
	fix = func() { _ = os.Chmod(dir, 0o755) }
	t.Cleanup(fix)
	return fix
}

// put registra o pagamento no Mercado Pago de mentira.
func (f *checkoutFixture) put(o orders.Order, id int64, status string) {
	f.gw.mu.Lock()
	defer f.gw.mu.Unlock()
	f.gw.payments[id] = mercadopago.Payment{ID: id, Status: status, ExternalReference: o.ID, AmountBRL: o.Totals.TotalBRL, Method: "pix"}
}

func (f *checkoutFixture) notice(t *testing.T, id int64, want int) {
	t.Helper()
	if rec := f.webhook(t, strconv.FormatInt(id, 10), testWebhookSecret); rec.Code != want {
		t.Fatalf("aviso = %d %s, esperado %d", rec.Code, rec.Body, want)
	}
}

func unitsSold(t *testing.T, st *trades.Store) int {
	t.Helper()
	all, err := st.List()
	if err != nil {
		t.Fatal(err)
	}
	n := 0
	for _, tr := range all {
		if tr.Status == "sold" {
			n += tr.Qty
		}
	}
	return n
}

// wantWaiting confere o pedido pago que espera a baixa: nada de recusado, vencido, pago
// nem chance de pagar de novo.
func (f *checkoutFixture) wantWaiting(t *testing.T, id string, payID int64) orders.Order {
	t.Helper()
	o := f.order(t, id)
	if o.StockPending == nil || o.StockPending.PaymentID != payID || o.Status != orders.StatusPending || !o.PaidAt.IsZero() {
		t.Fatalf("pedido = %s, marca %+v, pago em %v", o.Status, o.StockPending, o.PaidAt)
	}
	later := time.Now().Add(240 * time.Hour)
	if orders.EffectiveStatus(o, later) != orders.StatusPending || !o.Reserves(later) {
		t.Fatal("o pedido pago venceu ou soltou a reserva")
	}
	if _, _, ok := failedAt(o, later); ok || reminderDue(o, time.Now().Add(20*time.Minute)) {
		t.Fatal("o pedido pago entrou na recuperação de quem não pagou")
	}
	if strings.Contains(o.Notes, "falhou") {
		t.Fatalf("notas = %q", o.Notes)
	}
	view, raw := f.public(t, id)
	if view.Status != orders.StatusPending || !view.CardOpen || !view.CardReview || !view.PaymentReceived || view.InitPoint != "" || view.Held || view.SiteRefusal || view.CardForm != nil {
		t.Fatalf("página = %s", raw)
	}
	if view.Pix != nil && (view.Pix.Code != "" || view.Pix.QRBase64 != "") {
		t.Fatalf("a página ainda mostra o Pix: %s", raw)
	}
	if strings.Contains(raw, "stockPending") {
		t.Fatalf("a marca interna vazou para a página: %s", raw)
	}
	return o
}

func (f *checkoutFixture) wantPaid(t *testing.T, id string, units int) orders.Order {
	t.Helper()
	o := f.order(t, id)
	if o.Status != orders.StatusPaid || o.PaidAt.IsZero() || o.StockPending != nil {
		t.Fatalf("pedido = %s, marca %+v, notas %q", o.Status, o.StockPending, o.Notes)
	}
	if got := unitsSold(t, f.store); got != units {
		t.Fatalf("unidades vendidas = %d, esperado %d", got, units)
	}
	return o
}

// tick faz a conferência automática passados lateCheck da última tentativa.
func (f *checkoutFixture) tick(t *testing.T, id string) error {
	t.Helper()
	if _, err := f.s.Checkout.Orders.Update(id, func(o *orders.Order) {
		if o.StockPending != nil {
			o.StockPending.Since = o.StockPending.Since.Add(-lateCheck)
			o.StockPending.LastTry = o.StockPending.LastTry.Add(-lateCheck)
		}
	}); err != nil {
		t.Fatal(err)
	}
	return f.s.paymentCheckTick(context.Background())
}

func TestStockFailureAnswers500AndKeepsOrderWaiting(t *testing.T) {
	for name, mode := range map[string]os.FileMode{"não grava": 0o500, "não lê": 0} {
		t.Run(name, func(t *testing.T) {
			f := splitFiles(t, checkoutServer(t))
			o := f.createOrder(t)
			f.put(o, 1, "approved")
			fix := jam(t, folderOf(f.store), mode)
			f.notice(t, 1, http.StatusInternalServerError)
			f.notice(t, 1, http.StatusInternalServerError)
			if got := f.order(t, o.ID); got.StockPending == nil || got.StockPending.Tries != 2 || got.HoldsStock() {
				t.Fatalf("marca = %+v", got.StockPending)
			}
			fix()
			f.wantWaiting(t, o.ID, 1)
			if got := unitsSold(t, f.store); got != 0 {
				t.Fatalf("vendidas = %d", got)
			}
			f.notice(t, 1, http.StatusOK)
			f.wantPaid(t, o.ID, 2)
			f.notice(t, 1, http.StatusOK)
			f.wantPaid(t, o.ID, 2)
		})
	}
}

// twoGames é um pedido de dois itens, cada um num arquivo de estoque.
func twoGames(t *testing.T) (f *checkoutFixture, other *trades.Store, o orders.Order) {
	t.Helper()
	f = splitFiles(t, checkoutServer(t))
	other = trades.NewStore(filepath.Join(t.TempDir(), "trades.json"), logx.New(io.Discard))
	f.s.games["pokemon"] = &GameStack{Game: game.Game{ID: "pokemon", Name: "Pokémon"}, Trades: other}
	lot, err := other.Add(trades.Trade{Number: "EX-001", Name: "Outra Carta", Qty: 3, BuyBRL: 5, Status: "holding"})
	if err != nil {
		t.Fatal(err)
	}
	listed(t, other, lot)
	o = f.seed(t, orders.Order{Number: 7, Buyer: orders.Buyer{Name: "Ana Exemplo", Email: "ana@example.com"}, ExpiresAt: time.Now().Add(time.Hour),
		Totals: orders.Totals{TotalBRL: 510},
		Lines: []orders.Line{
			{SKU: teachSKU, Game: "onepiece", Name: "Teach", Qty: 2, UnitBRL: 250},
			{SKU: trades.SKU("pokemon", lot), Game: "pokemon", Name: lot.Name, Qty: 1, UnitBRL: 10},
		}})
	return f, other, o
}

// Dois itens, o segundo falha, o aviso repete: cada unidade sai uma vez só.
func TestStockFailureHalfwayNeverSellsTwice(t *testing.T) {
	f, other, o := twoGames(t)
	f.put(o, 1, "approved")
	fix := jam(t, folderOf(other), 0o500)
	for range 3 {
		f.notice(t, 1, http.StatusInternalServerError)
		if a, b := unitsSold(t, f.store), unitsSold(t, other); a != 2 || b != 0 {
			t.Fatalf("vendidas = %d e %d, esperado 2 e 0", a, b)
		}
	}
	got := f.wantWaiting(t, o.ID, 1)
	if len(got.Lines[0].TradeIDs) == 0 || len(got.Lines[1].TradeIDs) != 0 {
		t.Fatalf("o pedido não guardou o que já saiu: %+v", got.Lines)
	}
	fix()
	for range 2 {
		f.notice(t, 1, http.StatusOK)
		f.wantPaid(t, o.ID, 2)
		if b := unitsSold(t, other); b != 1 {
			t.Fatalf("segundo item vendido %d vezes", b)
		}
	}
}

// O estoque baixa pela metade e o arquivo de pedidos também não grava: a marca se perde, e o
// aviso repetido acha a venda pelo nome do comprador no estoque (adoptRecordedSales).
func TestStockFailureHalfwayWithOrdersFileDown(t *testing.T) {
	f, other, o := twoGames(t)
	f.put(o, 1, "approved")
	fixStock := jam(t, folderOf(other), 0o500)
	fixOrders := jam(t, folderOf(f.s.Checkout.Orders), 0o500)
	f.notice(t, 1, http.StatusInternalServerError)
	if got := f.order(t, o.ID); got.StockPending != nil || got.HoldsStock() {
		t.Fatalf("controle: o arquivo de pedidos não gravava, e guardou %+v", got)
	}
	fixOrders()
	f.notice(t, 1, http.StatusInternalServerError)
	if got := f.wantWaiting(t, o.ID, 1); !got.HoldsStock() {
		t.Fatal("o pedido não adotou a venda já gravada")
	}
	fixStock()
	f.notice(t, 1, http.StatusOK)
	f.wantPaid(t, o.ID, 2)
	if b := unitsSold(t, other); b != 1 {
		t.Fatalf("segundo item vendido %d vezes", b)
	}
}

func TestStockFailureOnSiteCard(t *testing.T) {
	d := newCardDesk(t)
	f := d.f
	splitFiles(t, f)
	d.id = createCardOrder(t, f, cardOrderBody()).ID
	d.answers("approved", false)
	fix := jam(t, folderOf(f.store), 0o500)
	if rec := d.touch(t); rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"approved"`) {
		t.Fatalf("cartão = %d %s", rec.Code, rec.Body)
	}
	payID := d.order(t).MP.PaymentID
	f.wantWaiting(t, d.id, payID)
	// Outro toque em pagar não cobra de novo, nem com o prazo do pedido vencido.
	f.expire(t, d.id)
	if rec := d.touch(t); rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"approved"`) {
		t.Fatalf("segundo toque = %d %s", rec.Code, rec.Body)
	}
	if n := len(d.gw.inputs); n != 1 {
		t.Fatalf("cobranças = %d", n)
	}
	fix()
	if err := f.tick(t, d.id); err != nil {
		t.Fatal(err)
	}
	f.wantPaid(t, d.id, 2)
}

func TestStockFailureOnSitePix(t *testing.T) {
	f, gw := pixServer(t, true)
	splitFiles(t, f)
	o := mustCreate(t, f, pixOrderBody())
	if view, raw := f.public(t, o.ID); view.Pix == nil || view.Pix.Code == "" {
		t.Fatalf("controle: antes de pagar a página mostra o Pix: %s", raw)
	}
	gw.move(o.MP.Pix.PaymentID, "approved", "accredited")
	fix := jam(t, folderOf(f.store), 0o500)
	f.notice(t, o.MP.Pix.PaymentID, http.StatusInternalServerError)
	f.expire(t, o.ID)
	f.wantWaiting(t, o.ID, o.MP.Pix.PaymentID)
	fix()
	f.notice(t, o.MP.Pix.PaymentID, http.StatusOK)
	f.wantPaid(t, o.ID, 2)
}

// A página do pedido (volta do Mercado Pago, com o número do pagamento) também aplica.
func TestStockFailureOnOrderPage(t *testing.T) {
	f := splitFiles(t, checkoutServer(t))
	o := f.createOrder(t)
	f.put(o, 1, "approved")
	fix := jam(t, folderOf(f.store), 0o500)
	open := func() {
		if rec := f.do(t, http.MethodGet, "/api/orders/"+o.ID+"?payment_id=1", nil, storefrontHeaders()); rec.Code != http.StatusOK {
			t.Fatalf("página = %d %s", rec.Code, rec.Body)
		}
	}
	open()
	f.wantWaiting(t, o.ID, 1)
	fix()
	open()
	f.wantPaid(t, o.ID, 2)
}

// Sem nenhum aviso novo, a conferência automática refaz a baixa. Enquanto o estoque não
// grava ela não conta como falha do Mercado Pago, que atrasaria os outros pedidos.
func TestStockFailureAutomaticCheck(t *testing.T) {
	f := splitFiles(t, checkoutServer(t))
	o := f.createOrder(t)
	f.put(o, 1, "approved")
	fix := jam(t, folderOf(f.store), 0o500)
	f.notice(t, 1, http.StatusInternalServerError)
	if err := f.s.paymentCheckTick(context.Background()); err != nil || f.order(t, o.ID).StockPending.Tries != 1 {
		t.Fatalf("tentou antes da hora: %v", err)
	}
	if err := f.tick(t, o.ID); err != nil {
		t.Fatalf("a falha do estoque virou falha da rodada: %v", err)
	}
	if got := f.wantWaiting(t, o.ID, 1); got.StockPending.Tries != 2 {
		t.Fatalf("tentativas = %d", got.StockPending.Tries)
	}
	fix()
	// Resposta trocada do Mercado Pago, com o pagamento de outro pedido: nada muda.
	stranger := o
	stranger.ID = "outro"
	f.put(stranger, 1, "approved")
	if err := f.tick(t, o.ID); err == nil {
		t.Fatal("o pagamento de outro pedido passou sem erro")
	}
	f.wantWaiting(t, o.ID, 1)
	f.put(o, 1, "approved")
	if err := f.tick(t, o.ID); err != nil {
		t.Fatal(err)
	}
	f.wantPaid(t, o.ID, 2)
}

func TestStockPendingRetrySpacing(t *testing.T) {
	now := time.Now()
	for _, tc := range []struct {
		age, since time.Duration
		want       bool
	}{
		{0, 30 * time.Second, false}, {0, time.Minute, true},
		{time.Hour, 14 * time.Minute, false}, {time.Hour, 15 * time.Minute, true},
		{240 * time.Hour, 29 * time.Minute, false}, {240 * time.Hour, 30 * time.Minute, true},
	} {
		last := now.Add(-tc.since)
		o := orders.Order{StockPending: &orders.StockPending{Since: last.Add(-tc.age), LastTry: last}}
		if got := stockPendingDue(o, now); got != tc.want {
			t.Errorf("idade %v, última há %v = %v", tc.age, tc.since, got)
		}
	}
	if stockPendingDue(orders.Order{}, now) {
		t.Error("pedido sem marca")
	}
}

// O pedido já vencido que é pago atrasado volta a esperar, e a nova tentativa confere de novo
// a reserva dos outros: quem reservou enquanto isso não perde a unidade.
func TestStockFailureLatePaymentStillRespectsOthers(t *testing.T) {
	f, _ := pixServer(t, true)
	splitFiles(t, f)
	late := mustCreate(t, f, pixOrderBody())
	f.expire(t, late.ID)
	body := pixOrderBody()
	body["buyer"] = map[string]string{"name": "Bia Lima", "email": "bia@example.com", "phone": "(11) 98888-7777", "cpf": "111.444.777-35"}
	other := mustCreate(t, f, body)
	f.put(late, 1, "approved")
	fix := jam(t, folderOf(f.store), 0)
	f.notice(t, 1, http.StatusInternalServerError)
	fix()
	if got := f.wantWaiting(t, late.ID, 1); got.StockPending.Was != orders.StatusExpired || got.StockPending.Held {
		t.Fatalf("marca = %+v", got.StockPending)
	}
	f.notice(t, 1, http.StatusOK)
	got := f.order(t, late.ID)
	if got.Status != orders.StatusOversold || !strings.Contains(got.Notes, takenNote) || got.StockPending != nil {
		t.Fatalf("pedido atrasado = %s %q", got.Status, got.Notes)
	}
	if strings.Count(got.Notes, "aprovado com o pedido já") != 1 {
		t.Fatalf("notas repetidas: %q", got.Notes)
	}
	if o := f.order(t, other.ID); o.Status != orders.StatusPending || unitsSold(t, f.store) != 0 {
		t.Fatalf("o outro comprador perdeu a vez: %s", o.Status)
	}
}

// Cancelado e pago depois (G909, decisão do CEO de 21/12, no lugar da regra do G679): o
// aprovado vai para Problemas sem tocar no estoque, então o estoque travado não gera marca
// de espera nem erro, e o aviso repetido não repete a nota.
func TestStockFailurePaidAfterCancelNotesOnce(t *testing.T) {
	f := splitFiles(t, checkoutServer(t))
	o := f.createOrder(t)
	if rec := f.do(t, http.MethodPatch, "/api/orders/"+o.ID, map[string]string{"status": "cancelled"}, adminHeaders); rec.Code != http.StatusOK {
		t.Fatalf("cancelar = %d %s", rec.Code, rec.Body)
	}
	f.put(o, 1, "approved")
	fix := jam(t, folderOf(f.store), 0o500)
	f.notice(t, 1, http.StatusOK)
	f.notice(t, 1, http.StatusOK)
	fix()
	f.notice(t, 1, http.StatusOK)
	got := f.order(t, o.ID)
	if got.Status != orders.StatusCancelled || got.StockPending != nil || !got.PaidAt.IsZero() || unitsSold(t, f.store) != 0 {
		t.Fatalf("pedido = %s, marca %+v, pago em %v", got.Status, got.StockPending, got.PaidAt)
	}
	if strings.Count(got.Notes, "pago depois de cancelado") != 1 || strings.Contains(got.Notes, "aprovado com o pedido já cancelado") {
		t.Fatalf("notas = %q", got.Notes)
	}
}

// Enquanto espera, o comprador que faz outro pedido não derruba o pago; quando a baixa
// grava, o pedido novo ainda não pago é cancelado para ele não pagar duas vezes.
func TestStockPendingSurvivesNewOrder(t *testing.T) {
	f, _ := pixServer(t, true)
	splitFiles(t, f)
	first := mustCreate(t, f, pixLines(1))
	f.put(first, 1, "approved")
	fix := jam(t, folderOf(f.store), 0o500)
	f.notice(t, 1, http.StatusInternalServerError)
	second := mustCreate(t, f, pixLines(1))
	if second.ID == first.ID {
		t.Fatal("o pedido pago foi oferecido de novo para pagar")
	}
	f.wantWaiting(t, first.ID, 1)
	fix()
	f.notice(t, 1, http.StatusOK)
	f.wantPaid(t, first.ID, 1)
	if got := f.order(t, second.ID); got.Status != orders.StatusCancelled || got.ReplacedBy != first.Number {
		t.Fatalf("pedido novo = %s, trocado por %d", got.Status, got.ReplacedBy)
	}
}

func TestStockPendingOtherNotices(t *testing.T) {
	waiting := func(t *testing.T) (*checkoutFixture, *trades.Store, orders.Order, func()) {
		f, other, o := twoGames(t)
		f.put(o, 1, "approved")
		fix := jam(t, folderOf(other), 0o500)
		f.notice(t, 1, http.StatusInternalServerError)
		return f, other, o, fix
	}
	for status, want := range map[string]orders.Status{"refunded": orders.StatusRefunded, "charged_back": orders.StatusRefunded, "cancelled": orders.StatusFailed} {
		t.Run(status, func(t *testing.T) {
			f, other, o, fix := waiting(t)
			fix()
			f.put(o, 1, status)
			f.notice(t, 1, http.StatusOK)
			got := f.order(t, o.ID)
			if got.Status != want || got.StockPending != nil || got.HoldsStock() || unitsSold(t, f.store)+unitsSold(t, other) != 0 {
				t.Fatalf("pedido = %s, marca %+v, notas %q", got.Status, got.StockPending, got.Notes)
			}
		})
	}
	t.Run("em análise de novo", func(t *testing.T) {
		f, _, o, _ := waiting(t)
		f.put(o, 1, "in_mediation")
		f.notice(t, 1, http.StatusOK)
		f.wantWaiting(t, o.ID, 1)
	})
	t.Run("recusa de outro pagamento", func(t *testing.T) {
		f, _, o, _ := waiting(t)
		f.put(o, 2, "rejected")
		f.notice(t, 2, http.StatusOK)
		f.wantWaiting(t, o.ID, 1)
	})
	t.Run("segundo pagamento aprovado", func(t *testing.T) {
		f, other, o, fix := waiting(t)
		f.put(o, 2, "approved")
		f.notice(t, 2, http.StatusOK)
		f.notice(t, 2, http.StatusOK)
		if got := f.wantWaiting(t, o.ID, 1); got.Notes != "pagamento duplicado 2" {
			t.Fatalf("notas = %q", got.Notes)
		}
		fix()
		f.notice(t, 1, http.StatusOK)
		if f.wantPaid(t, o.ID, 2); unitsSold(t, other) != 1 {
			t.Fatal("segundo item não saiu")
		}
	})
}

// No painel, o pedido que espera a baixa só aceita "reembolsado", e devolve o que saiu.
func TestStockPendingManualStatus(t *testing.T) {
	f, other, o := twoGames(t)
	f.put(o, 1, "approved")
	jam(t, folderOf(other), 0o500)
	f.notice(t, 1, http.StatusInternalServerError)
	for _, to := range []string{"cancelled", "paid", "shipped"} {
		if rec := f.do(t, http.MethodPatch, "/api/orders/"+o.ID, map[string]string{"status": to}, adminHeaders); rec.Code != http.StatusConflict {
			t.Fatalf("%s = %d %s", to, rec.Code, rec.Body)
		}
		f.wantWaiting(t, o.ID, 1)
	}
	if rec := f.do(t, http.MethodPatch, "/api/orders/"+o.ID, map[string]string{"status": "refunded"}, adminHeaders); rec.Code != http.StatusOK {
		t.Fatalf("reembolsado = %d %s", rec.Code, rec.Body)
	}
	got := f.order(t, o.ID)
	if got.Status != orders.StatusRefunded || got.StockPending != nil || got.HoldsStock() || unitsSold(t, f.store) != 0 {
		t.Fatalf("pedido = %s, marca %+v", got.Status, got.StockPending)
	}
	f.notice(t, 1, http.StatusOK)
	if got := f.order(t, o.ID); got.Status != orders.StatusRefunded || unitsSold(t, f.store) != 0 {
		t.Fatalf("o aviso repetido reviveu o pedido: %s", got.Status)
	}
}

// A caixa que não abre também espera: ela abre uma vez só.
func TestStockFailureOpeningPack(t *testing.T) {
	p := packServer(t, 1)
	f := splitFiles(t, p.checkoutFixture)
	o := f.seed(t, orders.Order{Number: 7, Buyer: orders.Buyer{Name: "Ana Exemplo"}, ExpiresAt: time.Now().Add(time.Hour),
		Totals: orders.Totals{TotalBRL: 1400},
		Lines:  []orders.Line{{SKU: linkBoxSKU, Game: "onepiece", Kind: "sealed", Name: "Box OP18", Qty: 2, UnitBRL: 700}}})
	f.put(o, 1, "approved")
	fix := jam(t, folderOf(f.store), 0o500)
	f.notice(t, 1, http.StatusInternalServerError)
	f.wantWaiting(t, o.ID, 1)
	fix()
	f.notice(t, 1, http.StatusOK)
	f.wantPaid(t, o.ID, 2)
	if cases, boxes := p.held(t, linkCaseSKU), p.held(t, linkBoxSKU); cases != 1 || boxes != 11 {
		t.Fatalf("sobraram %d caixas fechadas e %d boxes, esperado 1 e 11", cases, boxes)
	}
}
