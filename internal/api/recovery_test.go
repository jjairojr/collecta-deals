package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"testing"
	"time"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

var recoveryClock = time.Date(2026, 11, 26, 14, 0, 0, 0, saoPaulo)

// recoveryOrderAt monta um pedido cuja reserva venceu (ou vence) em expires. O
// pedido nasce ReservationTTL antes, então os casos não dependem do prazo da
// reserva.
func recoveryOrderAt(id string, expires time.Time, status orders.Status, phone string) orders.Order {
	created := expires.Add(-orders.ReservationTTL)
	return orders.Order{
		ID: id, Number: len(id), Status: status,
		Lines:         []orders.Line{{SKU: "x", Name: "Booster", Qty: 1, UnitBRL: 30}},
		Buyer:         orders.Buyer{Name: "Cliente Teste", Phone: phone, Email: id + "@exemplo.test"},
		PaymentMethod: orders.PaymentPix,
		CreatedAt:     created, UpdatedAt: created, ExpiresAt: expires,
	}
}

func candidateIDs(list []orders.Order) []string {
	ids := []string{}
	for _, o := range list {
		ids = append(ids, o.ID)
	}
	return ids
}

func TestRecoveryCandidatesRules(t *testing.T) {
	now := recoveryClock
	expired := recoveryOrderAt("expirado", now.Add(-90*time.Minute), orders.StatusPending, "62 99999-0001")
	tooSoon := recoveryOrderAt("cedo", now.Add(-10*time.Minute), orders.StatusPending, "62 99999-0002") // expirou há 10 min
	tooOld := recoveryOrderAt("velho", now.Add(-(19*time.Hour + 30*time.Minute)), orders.StatusPending, "62 99999-0003")
	stillPending := recoveryOrderAt("pendente", now.Add(20*time.Minute), orders.StatusPending, "62 99999-0004")
	failed := recoveryOrderAt("recusado", now.Add(-150*time.Minute), orders.StatusFailed, "62 99999-0005")
	failed.PaymentMethod = orders.PaymentCard
	failed.UpdatedAt = now.Add(-2 * time.Hour)
	amountMismatch := recoveryOrderAt("divergente", now.Add(-150*time.Minute), orders.StatusFailed, "62 99999-0006")
	amountMismatch.MP.Status = "approved"
	amountMismatch.UpdatedAt = now.Add(-2 * time.Hour)
	retried := recoveryOrderAt("tentou", now.Add(-150*time.Minute), orders.StatusPending, "62 99999-0007")
	retriedPaid := recoveryOrderAt("pagou", now.Add(-90*time.Minute), orders.StatusPaid, "(62) 99999-0007")
	notifiedBefore := recoveryOrderAt("avisado", now.Add(-(5*24*time.Hour - 30*time.Minute)), orders.StatusPending, "62 99999-0008")
	notifiedBefore.RecoveryNotifiedAt = now.Add(-5 * 24 * time.Hour)
	again := recoveryOrderAt("denovo", now.Add(-90*time.Minute), orders.StatusPending, "62 99999-0008")
	noPhone := recoveryOrderAt("semtelefone", now.Add(-90*time.Minute), orders.StatusPending, "")

	got := candidateIDs(recoveryCandidates([]orders.Order{
		expired, tooSoon, tooOld, stillPending, failed, amountMismatch, retried, retriedPaid, notifiedBefore, again, noPhone,
	}, now, false))
	want := map[string]bool{"expirado": true, "recusado": true}
	if len(got) != len(want) {
		t.Fatalf("candidatos = %v, quero só expirado e recusado", got)
	}
	for _, id := range got {
		if !want[id] {
			t.Fatalf("candidatos = %v, quero só expirado e recusado", got)
		}
	}
}

func TestRecoveryCandidatesOnePerBuyer(t *testing.T) {
	now := recoveryClock
	older := recoveryOrderAt("a", now.Add(-210*time.Minute), orders.StatusPending, "62 99999-0001")
	newer := recoveryOrderAt("b", now.Add(-90*time.Minute), orders.StatusPending, "62 99999-0001")
	if got := candidateIDs(recoveryCandidates([]orders.Order{older, newer}, now, false)); len(got) != 1 || got[0] != "b" {
		t.Fatalf("candidatos = %v, quero só o mais novo", got)
	}
}

func TestRecoveryReasons(t *testing.T) {
	now := recoveryClock
	pix := recoveryOrderAt("p", now.Add(-90*time.Minute), orders.StatusPending, "62 99999-0001")
	if _, reason, ok := failedAt(pix, now); !ok || reason != recoveryReasonPix {
		t.Fatalf("pix = %q %v", reason, ok)
	}
	card := recoveryOrderAt("c", now.Add(-90*time.Minute), orders.StatusFailed, "62 99999-0001")
	if _, reason, ok := failedAt(card, now); !ok || reason != recoveryReasonFail {
		t.Fatalf("cartão = %q %v", reason, ok)
	}
	paid := recoveryOrderAt("pg", now.Add(-90*time.Minute), orders.StatusPaid, "62 99999-0001")
	if _, _, ok := failedAt(paid, now); ok {
		t.Fatal("pedido pago não é candidato")
	}
}

func (f *checkoutFixture) seedExpired(t *testing.T, now time.Time) orders.Order {
	t.Helper()
	o, err := f.s.Checkout.Orders.Create(func(map[string]int, []orders.Order) (orders.Order, error) {
		o := recoveryOrderAt("", now.Add(-90*time.Minute), orders.StatusPending, "62 99999-0001")
		return o, nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return o
}

func TestRecoveryEndpointsOffByDefault(t *testing.T) {
	f := checkoutServer(t)
	f.s.postSale.now = func() time.Time { return recoveryClock }
	f.seedExpired(t, recoveryClock)
	admin := map[string]string{"X-Admin-Token": "admin"}

	t.Setenv(recoveryEnvFlag, "")
	t.Setenv(recoveryEnvText, "Oi {nome}")
	rec := f.do(t, http.MethodGet, "/api/recovery/orders", nil, admin)
	var out recoveryList
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || rec.Code != http.StatusOK || out.On || len(out.Orders) != 0 {
		t.Fatalf("desligado: %d %s", rec.Code, rec.Body)
	}
	if rec := f.do(t, http.MethodPost, "/api/recovery/orders/x/sent", nil, admin); rec.Code != http.StatusForbidden {
		t.Fatalf("marcar desligado = %d", rec.Code)
	}

	t.Setenv(recoveryEnvFlag, "1")
	t.Setenv(recoveryEnvText, "")
	rec = f.do(t, http.MethodGet, "/api/recovery/orders", nil, admin)
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || out.On || len(out.Orders) != 0 {
		t.Fatalf("sem texto aprovado devia continuar desligado: %s", rec.Body)
	}
	if rec := f.do(t, http.MethodGet, "/api/recovery/orders", nil, nil); rec.Code != http.StatusUnauthorized {
		t.Fatalf("sem token = %d", rec.Code)
	}
}

func TestRecoveryEndpointsOn(t *testing.T) {
	f := checkoutServer(t)
	now := recoveryClock
	f.s.postSale.now = func() time.Time { return now }
	o := f.seedExpired(t, now)
	admin := map[string]string{"X-Admin-Token": "admin"}
	t.Setenv(recoveryEnvFlag, "1")
	t.Setenv(recoveryEnvText, "Oi, {nome}! Seu pedido #{numero} não foi pago: {link}")

	rec := f.do(t, http.MethodGet, "/api/recovery/orders", nil, admin)
	var out recoveryList
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || !out.On || len(out.Orders) != 1 {
		t.Fatalf("ligado: %d %s", rec.Code, rec.Body)
	}
	got := out.Orders[0]
	wantLink := "https://site.test/pedido/" + o.ID
	if got.Reason != recoveryReasonPix || got.Phone != "5562999990001" || got.Link != wantLink || got.FirstName != "Cliente" ||
		got.Message != "Oi, Cliente! Seu pedido #"+itoaTest(o.Number)+" não foi pago: "+wantLink {
		t.Fatalf("pedido = %+v", got)
	}

	if rec := f.do(t, http.MethodPost, "/api/recovery/orders/"+o.ID+"/sent", nil, admin); rec.Code != http.StatusOK {
		t.Fatalf("marcar = %d %s", rec.Code, rec.Body)
	}
	if rec := f.do(t, http.MethodPost, "/api/recovery/orders/"+o.ID+"/sent", nil, admin); rec.Code != http.StatusConflict {
		t.Fatalf("marcar de novo = %d", rec.Code)
	}
	rec = f.do(t, http.MethodGet, "/api/recovery/orders", nil, admin)
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || len(out.Orders) != 0 {
		t.Fatalf("depois de enviado devia sair da lista: %s", rec.Body)
	}

	night := time.Date(2026, 11, 26, 22, 30, 0, 0, saoPaulo)
	f.s.postSale.now = func() time.Time { return night }
	rec = f.do(t, http.MethodGet, "/api/recovery/orders", nil, admin)
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || !out.OutOfHours || len(out.Orders) != 0 {
		t.Fatalf("fora do horário: %s", rec.Body)
	}
}

func itoaTest(n int) string {
	b, _ := json.Marshal(n)
	return string(b)
}

func TestRecoveryAgentRoutes(t *testing.T) {
	f := checkoutServer(t)
	now := recoveryClock
	f.s.postSale.now = func() time.Time { return now }
	o := f.seedExpired(t, now)
	list := "/api/postsale/agent/recovery/orders"
	sent := list + "/" + o.ID + "/sent"
	t.Setenv(recoveryEnvFlag, "1")
	t.Setenv(recoveryEnvText, "Oi, {nome}! Pedido #{numero}: {link}")

	if rec := f.do(t, http.MethodGet, list, nil, agentAuth()); rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("sem token de agente configurado = %d", rec.Code)
	}
	f.s.PostSale.AgentToken = testAgentToken
	if rec := f.do(t, http.MethodGet, list, nil, map[string]string{"X-Admin-Token": "admin"}); rec.Code != http.StatusUnauthorized {
		t.Fatalf("token de admin na rota de agente = %d", rec.Code)
	}

	rec := f.do(t, http.MethodGet, list, nil, agentAuth())
	var out recoveryList
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || rec.Code != http.StatusOK || !out.On || len(out.Orders) != 1 || out.Orders[0].ID != o.ID || out.Orders[0].Message == "" {
		t.Fatalf("lista do agente: %d %s", rec.Code, rec.Body)
	}
	rec = f.do(t, http.MethodPost, sent, nil, agentAuth())
	var ok struct {
		OK bool `json:"ok"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &ok); err != nil || rec.Code != http.StatusOK || !ok.OK {
		t.Fatalf("marcar pelo agente = %d %s", rec.Code, rec.Body)
	}
	if rec := f.do(t, http.MethodPost, sent, nil, agentAuth()); rec.Code != http.StatusConflict {
		t.Fatalf("marcar de novo pelo agente = %d", rec.Code)
	}

	t.Setenv(recoveryEnvFlag, "")
	rec = f.do(t, http.MethodGet, list, nil, agentAuth())
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || rec.Code != http.StatusOK || out.On || len(out.Orders) != 0 {
		t.Fatalf("desligado pelo agente: %d %s", rec.Code, rec.Body)
	}
}

const testPixText = "Oi, {nome}! Pedido #{numero} esperando o Pix: {link}"

// reminderOrderAt monta um pedido Pix pendente criado há age, que vence 2 h depois de criado.
func reminderOrderAt(id string, now time.Time, age time.Duration, phone string) orders.Order {
	o := recoveryOrderAt(id, now.Add(-age).Add(orders.ReservationTTL), orders.StatusPending, phone)
	o.MP.InitPoint = "https://mp.test/" + id
	return o
}

func (f *checkoutFixture) seed(t *testing.T, o orders.Order) orders.Order {
	t.Helper()
	got, err := f.s.Checkout.Orders.Create(func(map[string]int, []orders.Order) (orders.Order, error) { return o, nil })
	if err != nil {
		t.Fatal(err)
	}
	// Create carimba a hora do relógio: volta para a hora do teste.
	got, err = f.s.Checkout.Orders.Update(got.ID, func(cur *orders.Order) { cur.CreatedAt = o.CreatedAt })
	if err != nil {
		t.Fatal(err)
	}
	return got
}

func TestReminderCandidates(t *testing.T) {
	now := recoveryClock
	const phone = "62 99999-0001"
	base := func() orders.Order { return reminderOrderAt("a", now, 20*time.Minute, phone) }
	with := func(change func(*orders.Order)) []orders.Order {
		o := base()
		change(&o)
		return []orders.Order{o}
	}
	other := func(change func(*orders.Order)) []orders.Order {
		o := reminderOrderAt("z", now, 3*24*time.Hour, phone)
		change(&o)
		return []orders.Order{base(), o}
	}
	cases := map[string]struct {
		list []orders.Order
		want int
	}{
		"15 min depois de criado":             {[]orders.Order{reminderOrderAt("a", now, 15*time.Minute, phone)}, 1},
		"antes de 15 min":                     {[]orders.Order{reminderOrderAt("a", now, 15*time.Minute-time.Second, phone)}, 0},
		"faltam 20 min":                       {[]orders.Order{reminderOrderAt("a", now, 100*time.Minute, phone)}, 1},
		"faltam menos de 20 min":              {[]orders.Order{reminderOrderAt("a", now, 100*time.Minute+time.Second, phone)}, 0},
		"cartão":                              {with(func(o *orders.Order) { o.PaymentMethod = orders.PaymentCard }), 0},
		"sem forma, Pix no Mercado Pago":      {with(func(o *orders.Order) { o.PaymentMethod, o.MP.Method = orders.PaymentAny, "pix" }), 1},
		"pago":                                {with(func(o *orders.Order) { o.Status = orders.StatusPaid }), 0},
		"cancelado":                           {with(func(o *orders.Order) { o.Status = orders.StatusCancelled }), 0},
		"sem link de pagamento":               {with(func(o *orders.Order) { o.MP.InitPoint = "" }), 0},
		"sem telefone":                        {with(func(o *orders.Order) { o.Buyer.Phone = "" }), 0},
		"já avisado":                          {with(func(o *orders.Order) { o.RecoveryNotifiedAt = now.Add(-time.Minute) }), 0},
		"liberado, falta confirmar":           {with(func(o *orders.Order) { o.RecoveryClaimedAt = now.Add(-time.Minute) }), 1},
		"outro pedido avisado em 7 dias":      {other(func(o *orders.Order) { o.RecoveryNotifiedAt = now.Add(-2 * 24 * time.Hour) }), 0},
		"outro pedido liberado em 7 dias":     {other(func(o *orders.Order) { o.RecoveryClaimedAt = now.Add(-2 * 24 * time.Hour) }), 0},
		"outro pedido avisado há 8 dias":      {other(func(o *orders.Order) { o.RecoveryNotifiedAt = now.Add(-8 * 24 * time.Hour) }), 1},
		"pedido mais novo, do mesmo telefone": {[]orders.Order{base(), reminderOrderAt("b", now, 2*time.Minute, phone)}, 0},
		"o mais novo está pago": {[]orders.Order{base(), func() orders.Order {
			o := reminderOrderAt("b", now, 2*time.Minute, phone)
			o.Status = orders.StatusPaid
			return o
		}()}, 0},
		"dois pendentes: um só por cliente": {[]orders.Order{base(), reminderOrderAt("b", now, 40*time.Minute, phone)}, 1},
		"liberado e outro mais novo do mesmo telefone: nem um nem outro": {[]orders.Order{
			func() orders.Order {
				o := reminderOrderAt("a", now, 60*time.Minute, phone)
				o.RecoveryClaimedAt = now.Add(-30 * time.Minute)
				return o
			}(), reminderOrderAt("b", now, 20*time.Minute, phone)}, 0},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			if got := candidateIDs(recoveryCandidates(c.list, now, true)); len(got) != c.want {
				t.Fatalf("candidatos = %v, quero %d", got, c.want)
			}
			if got := candidateIDs(recoveryCandidates(c.list, now, false)); len(got) != 0 {
				t.Fatalf("sem o lembrete ligado nenhum pendente entra: %v", got)
			}
		})
	}
}

// Quem teve o lembrete liberado não recebe depois a mensagem de expirado nem a de
// recusado, com a entrega confirmada ou não e com o lembrete desligado depois.
func TestReminderReplacesLaterMessages(t *testing.T) {
	now := recoveryClock
	for _, status := range []orders.Status{orders.StatusPending, orders.StatusFailed} {
		o := recoveryOrderAt("a", now.Add(-90*time.Minute), status, "62 99999-0001")
		if got := recoveryCandidates([]orders.Order{o}, now, true); len(got) != 1 {
			t.Fatalf("controle %s: sem lembrete a mensagem de hoje sai: %v", status, candidateIDs(got))
		}
		o.RecoveryClaimedAt = o.CreatedAt.Add(20 * time.Minute)
		for _, on := range []bool{true, false} {
			if got := recoveryCandidates([]orders.Order{o}, now, on); len(got) != 0 {
				t.Fatalf("%s com lembrete liberado não recebe outra: %v", status, candidateIDs(got))
			}
		}
	}
}

func reminderFixture(t *testing.T) (*checkoutFixture, orders.Order) {
	t.Helper()
	f := checkoutServer(t)
	f.s.postSale.now = func() time.Time { return recoveryClock }
	f.s.PostSale.AgentToken = testAgentToken
	t.Setenv(recoveryEnvFlag, "1")
	t.Setenv(recoveryEnvText, "Texto 1 {numero}")
	t.Setenv(recoveryEnvPixText, testPixText)
	return f, f.seed(t, reminderOrderAt("", recoveryClock, 20*time.Minute, "62 99999-0001"))
}

func (f *checkoutFixture) reminderList(t *testing.T) recoveryList {
	t.Helper()
	rec := f.do(t, http.MethodGet, "/api/postsale/agent/recovery/orders", nil, agentAuth())
	var out recoveryList
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || rec.Code != http.StatusOK {
		t.Fatalf("lista: %d %s", rec.Code, rec.Body)
	}
	return out
}

func (f *checkoutFixture) reminderCheck(t *testing.T, id string) recoveryCheck {
	t.Helper()
	rec := f.do(t, http.MethodPost, "/api/postsale/agent/recovery/orders/"+id+"/check", nil, agentAuth())
	var out recoveryCheck
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || rec.Code != http.StatusOK {
		t.Fatalf("conferência: %d %s", rec.Code, rec.Body)
	}
	if out.Send == (out.Message == "") || out.Send == (out.Why != "") {
		t.Fatalf("libera com mensagem, recusa com motivo: %+v", out)
	}
	return out
}

func TestReminderOffWithoutItsText(t *testing.T) {
	f, o := reminderFixture(t)
	if got := f.reminderList(t); len(got.Orders) != 1 {
		t.Fatalf("controle: ligado, o pedido aparece: %+v", got.Orders)
	}
	for name, off := range map[string]func(){
		"sem o texto novo":   func() { t.Setenv(recoveryEnvPixText, "  ") },
		"sem o texto 1":      func() { t.Setenv(recoveryEnvPixText, testPixText); t.Setenv(recoveryEnvText, "") },
		"recuperação parada": func() { t.Setenv(recoveryEnvText, "Texto 1"); t.Setenv(recoveryEnvFlag, "") },
	} {
		off()
		if got := f.reminderList(t); len(got.Orders) != 0 {
			t.Fatalf("%s: %+v", name, got.Orders)
		}
		if rec := f.do(t, http.MethodPost, "/api/postsale/agent/recovery/orders/"+o.ID+"/check", nil, agentAuth()); rec.Code != http.StatusForbidden {
			t.Fatalf("%s: conferência = %d", name, rec.Code)
		}
		t.Setenv(recoveryEnvFlag, "1")
		t.Setenv(recoveryEnvText, "Texto 1")
		t.Setenv(recoveryEnvPixText, testPixText)
	}
	if got, _ := f.s.Checkout.Orders.Get(o.ID); !got.RecoveryClaimedAt.IsZero() {
		t.Fatal("desligado não marca nada")
	}
}

func TestReminderFlow(t *testing.T) {
	f, o := reminderFixture(t)
	list := f.reminderList(t)
	if len(list.Orders) != 1 {
		t.Fatalf("lista = %+v", list)
	}
	it := list.Orders[0]
	if it.Reason != recoveryReasonReminder || !it.Check || it.Message != "" || !it.ExpiresAt.Equal(o.ExpiresAt) || !it.FailedAt.IsZero() {
		t.Fatalf("o lembrete vem sem mensagem, para conferir: %+v", it)
	}
	if rec := f.do(t, http.MethodPost, "/api/postsale/agent/recovery/orders/"+o.ID+"/check", nil, nil); rec.Code != http.StatusUnauthorized {
		t.Fatalf("sem token = %d", rec.Code)
	}
	if rec := f.do(t, http.MethodPost, "/api/postsale/agent/recovery/orders/nao-existe/check", nil, agentAuth()); rec.Code != http.StatusNotFound {
		t.Fatalf("pedido que não existe = %d", rec.Code)
	}
	want := "Oi, Cliente! Pedido #" + itoaTest(o.Number) + " esperando o Pix: https://site.test/pedido/" + o.ID
	if got := f.reminderCheck(t, o.ID); !got.Send || got.Message != want {
		t.Fatalf("liberação = %+v", got)
	}
	first, _ := f.s.Checkout.Orders.Get(o.ID)
	if !first.RecoveryClaimedAt.Equal(recoveryClock) || !first.RecoveryNotifiedAt.IsZero() || first.Status != orders.StatusPending {
		t.Fatalf("liberado: %+v", first)
	}
	// Rodada seguinte, entrega ainda não confirmada: volta com o mesmo texto.
	f.s.postSale.now = func() time.Time { return recoveryClock.Add(10 * time.Minute) }
	if len(f.reminderList(t).Orders) != 1 || f.reminderCheck(t, o.ID).Message != want {
		t.Fatal("sem confirmação, volta para o Atendente conferir a entrega")
	}
	if again, _ := f.s.Checkout.Orders.Get(o.ID); !again.RecoveryClaimedAt.Equal(recoveryClock) {
		t.Fatalf("a primeira liberação fica: %v", again.RecoveryClaimedAt)
	}
	sent := "/api/postsale/agent/recovery/orders/" + o.ID + "/sent"
	if rec := f.do(t, http.MethodPost, sent, nil, agentAuth()); rec.Code != http.StatusOK {
		t.Fatalf("confirmar = %d %s", rec.Code, rec.Body)
	}
	if rec := f.do(t, http.MethodPost, sent, nil, agentAuth()); rec.Code != http.StatusConflict {
		t.Fatalf("confirmar de novo = %d", rec.Code)
	}
	if len(f.reminderList(t).Orders) != 0 || f.reminderCheck(t, o.ID).Send {
		t.Fatal("confirmado sai da lista e não libera de novo")
	}
	// Vencido, 30 min depois: nada de Texto 1.
	f.s.postSale.now = func() time.Time { return o.ExpiresAt.Add(30 * time.Minute) }
	if got := f.reminderList(t); len(got.Orders) != 0 {
		t.Fatalf("uma mensagem por pedido: %+v", got.Orders)
	}
}

func TestReminderNeverClaimsWhenPaidOrUnsure(t *testing.T) {
	pay := func(f *checkoutFixture, o orders.Order, id int64, status string) {
		f.gw.payments[id] = mercadopago.Payment{ID: id, Status: status, ExternalReference: o.ID, AmountBRL: 30, Method: "pix"}
	}
	search := func(f *checkoutFixture, results ...mercadopago.PaymentResult) {
		f.gw.search = func(context.Context, string) ([]mercadopago.PaymentResult, error) { return results, nil }
	}
	known := func(t *testing.T, f *checkoutFixture, o orders.Order, change func(*orders.Order)) {
		t.Helper()
		if _, err := f.s.Checkout.Orders.Update(o.ID, change); err != nil {
			t.Fatal(err)
		}
	}
	cases := map[string]struct {
		setup func(*testing.T, *checkoutFixture, orders.Order)
		send  bool
	}{
		"nenhuma cobrança": {func(*testing.T, *checkoutFixture, orders.Order) {}, true},
		"Pix gerado e não pago": {func(t *testing.T, f *checkoutFixture, o orders.Order) {
			pay(f, o, 10, "pending")
			known(t, f, o, func(o *orders.Order) { o.MP.PaymentID, o.MP.Status, o.MP.Method = 10, "pending", "pix" })
			search(f, mercadopago.PaymentResult{ID: 10, Status: "pending"})
		}, true},
		"pago, aviso atrasado e busca atrasada": {func(t *testing.T, f *checkoutFixture, o orders.Order) {
			pay(f, o, 10, "approved")
			known(t, f, o, func(o *orders.Order) { o.MP.PaymentID, o.MP.Status, o.MP.Method = 10, "pending", "pix" })
			search(f, mercadopago.PaymentResult{ID: 10, Status: "pending"})
		}, false},
		"pago num segundo Pix que só a busca conhece": {func(t *testing.T, f *checkoutFixture, o orders.Order) {
			pay(f, o, 10, "pending")
			pay(f, o, 11, "approved")
			search(f, mercadopago.PaymentResult{ID: 10, Status: "pending"}, mercadopago.PaymentResult{ID: 11, Status: "approved"})
		}, false},
		"pago numa tentativa antiga": {func(t *testing.T, f *checkoutFixture, o orders.Order) {
			pay(f, o, 10, "approved")
			pay(f, o, 11, "pending")
			known(t, f, o, func(o *orders.Order) {
				o.MP.PaymentID = 11
				o.MP.Attempts = []orders.PaymentAttempt{{PaymentID: 10, Status: "pending"}, {PaymentID: 11, Status: "pending"}}
			})
		}, false},
		"em análise": {func(t *testing.T, f *checkoutFixture, o orders.Order) {
			pay(f, o, 10, "in_process")
			search(f, mercadopago.PaymentResult{ID: 10, Status: "in_process"})
		}, false},
		"situação desconhecida": {func(t *testing.T, f *checkoutFixture, o orders.Order) {
			pay(f, o, 10, "algo_novo")
			search(f, mercadopago.PaymentResult{ID: 10, Status: "algo_novo"})
		}, false},
		"busca com erro": {func(t *testing.T, f *checkoutFixture, o orders.Order) {
			f.gw.search = func(context.Context, string) ([]mercadopago.PaymentResult, error) {
				return nil, errors.New("fora do ar")
			}
		}, false},
		"cobrança que não abre": {func(t *testing.T, f *checkoutFixture, o orders.Order) {
			search(f, mercadopago.PaymentResult{ID: 99, Status: "pending"})
		}, false},
		"cobranças demais": {func(t *testing.T, f *checkoutFixture, o orders.Order) {
			var many []mercadopago.PaymentResult
			for id := int64(1); id <= reminderMaxKnownCharges+1; id++ {
				pay(f, o, id, "pending")
				many = append(many, mercadopago.PaymentResult{ID: id, Status: "pending"})
			}
			search(f, many...)
		}, false},
		"pago durante a conferência": {func(t *testing.T, f *checkoutFixture, o orders.Order) {
			f.gw.search = func(context.Context, string) ([]mercadopago.PaymentResult, error) {
				_, err := f.s.Checkout.Orders.Update(o.ID, func(o *orders.Order) { o.Status = orders.StatusPaid })
				return nil, err
			}
		}, false},
		"fora do horário": {func(t *testing.T, f *checkoutFixture, o orders.Order) {
			night := time.Date(2026, 11, 26, 21, 0, 0, 0, saoPaulo)
			f.s.postSale.now = func() time.Time { return night }
			known(t, f, o, func(o *orders.Order) {
				o.CreatedAt, o.ExpiresAt = night.Add(-20*time.Minute), night.Add(100*time.Minute)
			})
		}, false},
		"último minuto da janela (20:59)": {func(t *testing.T, f *checkoutFixture, o orders.Order) {
			last := time.Date(2026, 11, 26, 20, 59, 0, 0, saoPaulo)
			f.s.postSale.now = func() time.Time { return last }
			known(t, f, o, func(o *orders.Order) {
				o.CreatedAt, o.ExpiresAt = last.Add(-20*time.Minute), last.Add(100*time.Minute)
			})
		}, true},
		"faltam menos de 20 min": {func(t *testing.T, f *checkoutFixture, o orders.Order) {
			f.s.postSale.now = func() time.Time { return o.ExpiresAt.Add(-19 * time.Minute) }
		}, false},
		"sem Mercado Pago": {func(t *testing.T, f *checkoutFixture, o orders.Order) { f.s.Checkout.Gateway = nil }, false},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			f, o := reminderFixture(t)
			c.setup(t, f, o)
			got := f.reminderCheck(t, o.ID)
			after, _ := f.s.Checkout.Orders.Get(o.ID)
			if got.Send != c.send || after.RecoveryClaimedAt.IsZero() == c.send {
				t.Fatalf("enviar = %v (quero %v), marcado em %v: %+v", got.Send, c.send, after.RecoveryClaimedAt, got)
			}
		})
	}
}

// Não liberado e vencido: segue valendo a mensagem de expirado, com o Texto 1.
func TestReminderNotClaimedKeepsExpiredMessage(t *testing.T) {
	f, o := reminderFixture(t)
	f.s.postSale.now = func() time.Time { return o.ExpiresAt.Add(30 * time.Minute) }
	got := f.reminderList(t)
	if len(got.Orders) != 1 || got.Orders[0].Reason != recoveryReasonPix || got.Orders[0].Check || got.Orders[0].Message != "Texto 1 "+itoaTest(o.Number) {
		t.Fatalf("expirado = %+v", got.Orders)
	}
}

// O texto aprovado pelo Jairo em 30/11/2026: três linhas, o link sozinho, sem ponto.
func TestReminderTextKeepsItsThreeLines(t *testing.T) {
	const approved = "Oi, {nome}! Vi que seu pedido #{numero} no site ainda tá esperando o Pix. Dá pra finalizar por aqui:\n{link}\nQualquer dúvida me chama 🩷"
	for name, env := range map[string]string{
		"com Enter":         approved,
		"Enter do Windows":  strings.ReplaceAll(approved, "\n", "\r\n"),
		"\\n escrito":       strings.ReplaceAll(approved, "\n", `\n`),
		"espaço nas pontas": "\n " + strings.ReplaceAll(approved, "\n", " \n ") + " \n",
	} {
		t.Run(name, func(t *testing.T) {
			f, o := reminderFixture(t)
			t.Setenv(recoveryEnvPixText, env)
			link := "https://site.test/pedido/" + o.ID
			want := "Oi, Cliente! Vi que seu pedido #" + itoaTest(o.Number) + " no site ainda tá esperando o Pix. Dá pra finalizar por aqui:\n" + link + "\nQualquer dúvida me chama 🩷"
			got := f.reminderCheck(t, o.ID)
			if got.Message != want {
				t.Fatalf("mensagem:\n%q\nquero:\n%q", got.Message, want)
			}
			if lines := strings.Split(got.Message, "\n"); len(lines) != 3 || lines[1] != link {
				t.Fatalf("link sozinho na linha: %q", lines)
			}
		})
	}
	// O Texto 1 continua como está na variável.
	t.Setenv(recoveryEnvText, `linha 1\n{link}.`)
	t.Setenv(recoveryEnvFlag, "1")
	if got := recoveryFromEnv().Text; got != `linha 1\n{link}.` {
		t.Fatalf("Texto 1 mudou: %q", got)
	}
}

// Lote 151: pedido com item vendido no balcão sai da recuperação, pendente ou
// vencido, e não passa na reconferência. Outro pedido do mesmo cliente segue.
func TestRecoverySkipsCounterSoldOrders(t *testing.T) {
	now := recoveryClock
	const phone = "62 99999-0001"
	pending := reminderOrderAt("pendente", now, 20*time.Minute, phone)
	expired := recoveryOrderAt("vencido", now.Add(-90*time.Minute), orders.StatusPending, phone)
	for _, c := range []struct {
		o        orders.Order
		reminder bool
	}{{pending, true}, {expired, true}, {expired, false}} {
		if got := candidateIDs(recoveryCandidates([]orders.Order{c.o}, now, c.reminder)); len(got) != 1 {
			t.Fatalf("controle %s: sem a marca entra: %v", c.o.ID, got)
		}
		marked := c.o
		marked.MarkCounterSold(now.Add(-time.Minute))
		if got := candidateIDs(recoveryCandidates([]orders.Order{marked}, now, c.reminder)); len(got) != 0 {
			t.Fatalf("%s marcado (lembrete %v) não entra: %v", c.o.ID, c.reminder, got)
		}
	}
	if reminderDue(func() orders.Order { o := pending; o.MarkCounterSold(now); return o }(), now) {
		t.Fatal("pedido marcado não recebe lembrete")
	}

	// O pedido mais novo do mesmo cliente, sem marca, continua aparecendo.
	older := recoveryOrderAt("marcado", now.Add(-150*time.Minute), orders.StatusPending, phone)
	older.MarkCounterSold(now.Add(-3 * time.Hour))
	newer := recoveryOrderAt("livre", now.Add(-90*time.Minute), orders.StatusPending, phone)
	if got := candidateIDs(recoveryCandidates([]orders.Order{older, newer}, now, false)); len(got) != 1 || got[0] != "livre" {
		t.Fatalf("candidatos = %v, quero só o pedido sem marca", got)
	}
	newPix := reminderOrderAt("livre", now, 20*time.Minute, phone)
	oldPix := reminderOrderAt("marcado", now, 40*time.Minute, phone)
	oldPix.MarkCounterSold(now.Add(-10 * time.Minute))
	if got := candidateIDs(recoveryCandidates([]orders.Order{oldPix, newPix}, now, true)); len(got) != 1 || got[0] != "livre" {
		t.Fatalf("lembrete = %v, quero só o pedido sem marca", got)
	}
}

func TestReminderCheckRefusesCounterSold(t *testing.T) {
	f, o := reminderFixture(t)
	if _, err := f.s.Checkout.Orders.Transact(o.ID, func(cur *orders.Order) error {
		cur.MarkCounterSold(recoveryClock.Add(-time.Minute))
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if got := f.reminderList(t); len(got.Orders) != 0 {
		t.Fatalf("pedido marcado fora da lista: %+v", got.Orders)
	}
	if got := f.reminderCheck(t, o.ID); got.Send {
		t.Fatalf("pedido marcado não é liberado: %+v", got)
	}
	if again, _ := f.s.Checkout.Orders.Get(o.ID); !again.RecoveryClaimedAt.IsZero() {
		t.Fatalf("recusado sem marcar a liberação: %v", again.RecoveryClaimedAt)
	}
	// Vencido, o mesmo pedido também não volta como Pix expirado.
	f.s.postSale.now = func() time.Time { return o.ExpiresAt.Add(30 * time.Minute) }
	if got := f.reminderList(t); len(got.Orders) != 0 {
		t.Fatalf("vencido e marcado fora da lista: %+v", got.Orders)
	}
}
