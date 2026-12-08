package api

import (
	"fmt"
	"net/http"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"opdeals/internal/consent"
	"opdeals/internal/conversations"
	"opdeals/internal/orders"
	"opdeals/internal/postsale"
)

func reviewServer(t *testing.T, live bool) *postSaleFixture {
	t.Helper()
	f := openBotServer(t)
	f.s.PostSale.Reviews = postsale.NewReviewStore(filepath.Join(t.TempDir(), "reviews.json"))
	f.s.PostSale.ReviewsLive = live
	f.s.Consents = consent.NewStore(filepath.Join(t.TempDir(), "consents.json"))
	return f
}

// receivedOrder cria um pedido do site entregue há `ago`.
func (f *postSaleFixture) receivedOrder(t *testing.T, name, phone string, ago time.Duration) orders.Order {
	t.Helper()
	o, err := f.s.Checkout.Orders.Create(func(map[string]int, []orders.Order) (orders.Order, error) {
		return orders.Order{
			Lines:    []orders.Line{{SKU: "x", Game: "onepiece", Kind: "single", Name: "Zoro", Qty: 1, UnitBRL: 10}},
			Buyer:    orders.Buyer{Name: name, Email: "c@example.com", Phone: phone, CPF: "52998224725"},
			Shipping: orders.Shipping{ServiceID: 17, PriceBRL: 12},
			Totals:   orders.Totals{ItemsBRL: 10, ShippingBRL: 12, TotalBRL: 22},
		}, nil
	})
	if err != nil {
		t.Fatal(err)
	}
	delivered := f.now.Add(-ago)
	o, err = f.s.Checkout.Orders.Update(o.ID, func(o *orders.Order) {
		o.Status = orders.StatusDelivered
		o.CreatedAt = delivered.Add(-5 * 24 * time.Hour)
		o.PaidAt = delivered.Add(-5 * 24 * time.Hour)
		o.ShippedAt = delivered.Add(-3 * 24 * time.Hour)
		o.DeliveredAt = delivered
	})
	if err != nil {
		t.Fatal(err)
	}
	return o
}

func (f *postSaleFixture) reviewPreview(t *testing.T) reviewPreview {
	t.Helper()
	rec := f.do(t, http.MethodGet, "/api/postsale/reviews", nil, admin())
	if rec.Code != http.StatusOK {
		t.Fatalf("preview %d %s", rec.Code, rec.Body.String())
	}
	return decodeBody[reviewPreview](t, rec)
}

func reviewItems(c outboxClaim) []outboxItem {
	var out []outboxItem
	for _, it := range c.Items {
		if it.Kind == conversations.KindReview {
			out = append(out, it)
		}
	}
	return out
}

func TestReviewOffShowsPreviewButQueuesNothing(t *testing.T) {
	f := reviewServer(t, false)
	f.receivedOrder(t, "joão pedro", "(62) 99999-1111", 3*24*time.Hour)
	if rec := f.do(t, http.MethodGet, "/api/postsale/reviews", nil, nil); rec.Code != http.StatusUnauthorized {
		t.Fatalf("sem admin: %d", rec.Code)
	}
	p := f.reviewPreview(t)
	if p.Live || p.Ready != 1 || len(p.Items) != 1 || p.Link != postsale.ReviewLink {
		t.Fatalf("%+v", p)
	}
	if !strings.HasPrefix(p.Items[0].Text, "Oii João, tudo bem?") || strings.Contains(p.Items[0].Phone, "9999") {
		t.Fatalf("%+v", p.Items[0])
	}
	if got := reviewItems(f.claim(t)); len(got) != 0 {
		t.Fatalf("desligado mandou %+v", got)
	}
}

func TestReviewDeliveredOpensConversationOncePerPhone(t *testing.T) {
	f := reviewServer(t, true)
	o := f.receivedOrder(t, "Ana Souza", "62999991111", 3*24*time.Hour)
	items := reviewItems(f.claim(t))
	if len(items) != 1 {
		t.Fatalf("claim %+v", items)
	}
	it := items[0]
	if it.Text != postsale.ReviewText("Ana") || it.Phone != "5562999991111" || it.FirstName != "Ana" || it.OrderNumber != o.Number {
		t.Fatalf("%+v", it)
	}
	if again := reviewItems(f.claim(t)); len(again) != 0 {
		t.Fatalf("reservado saiu de novo: %+v", again)
	}
	for range 2 {
		if rec := f.agentPost(t, "/api/postsale/agent/outbox/"+it.ID+"/delivered", nil); rec.Code != http.StatusOK {
			t.Fatalf("delivered %d %s", rec.Code, rec.Body.String())
		}
	}
	c := f.only(t)
	if c.Purpose != conversations.PurposeReview || c.State != conversations.StateWait || c.OrderID != o.ID ||
		!c.WindowEndsAt.Equal(f.now.Add(48*time.Hour)) || len(c.Messages) != 1 || c.Messages[0].Text != it.Text {
		t.Fatalf("%+v", c)
	}
	// A resposta do cliente vai para o posvenda_conversas com o motivo da conversa.
	watch := decodeBody[struct {
		Conversations []watchConversation `json:"conversations"`
	}](t, f.do(t, http.MethodGet, "/api/postsale/agent/watch", nil, agentAuth()))
	if len(watch.Conversations) != 1 || watch.Conversations[0].Purpose != conversations.PurposeReview {
		t.Fatalf("watch %+v", watch)
	}
	rec := f.agentPost(t, "/api/postsale/agent/conversations/"+c.ID+"/inbound", map[string]any{"messages": []map[string]any{{"text": "Chegou sim! Vou avaliar"}}})
	resp := decodeBody[agentInboundResponse](t, rec)
	if resp.Action != "answer" || resp.Context == nil || resp.Context.Purpose != conversations.PurposeReview || resp.Context.CanAddHow != reviewAddHow {
		t.Fatalf("inbound %+v", resp)
	}
	if rec := f.agentPost(t, "/api/postsale/agent/conversations/"+c.ID+"/link", map[string]any{"itens": []map[string]any{{"sku": "x", "qtd": 1}}}); rec.Code != http.StatusConflict {
		t.Fatalf("link no pedido de avaliação: %d", rec.Code)
	}
	// Pedido novo do mesmo telefone, meses depois: nunca mais pede avaliação.
	f.now = f.now.AddDate(0, 3, 0)
	f.receivedOrder(t, "Ana Souza", "+55 62 9999-1111", 3*24*time.Hour)
	if got := reviewItems(f.claim(t)); len(got) != 0 {
		t.Fatalf("segunda vez: %+v", got)
	}
	if p := f.reviewPreview(t); p.Asked != 1 || p.Ready != 0 {
		t.Fatalf("%+v", p)
	}
}

func TestReviewTimingAndQuietHours(t *testing.T) {
	f := reviewServer(t, true)
	f.receivedOrder(t, "Cedo", "62999990001", 47*time.Hour)      // menos de 2 dias
	f.receivedOrder(t, "Antigo", "62999990002", 61*24*time.Hour) // fora dos 60 dias
	shipped := f.receivedOrder(t, "Postado", "62999990003", 0)   // só postado
	if _, err := f.s.Checkout.Orders.Update(shipped.ID, func(o *orders.Order) {
		o.Status = orders.StatusShipped
		o.DeliveredAt = time.Time{}
		o.ShippedAt = f.now.Add(-9 * 24 * time.Hour)
	}); err != nil {
		t.Fatal(err)
	}
	p := f.reviewPreview(t)
	if p.Ready != 0 || p.NotYet != 2 {
		t.Fatalf("%+v", p)
	}
	f.now = f.now.Add(25 * time.Hour) // 10 dias da postagem e 2 dias da entrega
	if p := f.reviewPreview(t); p.Ready != 2 || p.Items[0].How != "10 dias depois da postagem" && p.Items[1].How != "10 dias depois da postagem" {
		t.Fatalf("%+v", p)
	}
	f.now = time.Date(f.now.Year(), f.now.Month(), f.now.Day(), 23, 0, 0, 0, saoPaulo)
	if got := reviewItems(f.claim(t)); len(got) != 0 {
		t.Fatalf("horário silencioso: %+v", got)
	}
}

func TestReviewExclusions(t *testing.T) {
	f := reviewServer(t, true)
	f.receivedOrder(t, "Pronta", "62999990010", 5*24*time.Hour)
	f.receivedOrder(t, "Saiu", "62999990011", 5*24*time.Hour)
	if err := f.s.Consents.Leave("62999990011", consent.SourceChat, f.now); err != nil {
		t.Fatal(err)
	}
	f.receivedOrder(t, "Reembolso", "62999990012", 5*24*time.Hour)
	refunded := f.receivedOrder(t, "Reembolso", "62999990012", 4*24*time.Hour)
	if _, err := f.s.Checkout.Orders.Update(refunded.ID, func(o *orders.Order) { o.Status = orders.StatusRefunded }); err != nil {
		t.Fatal(err)
	}
	f.receivedOrder(t, "Humano", "62999990013", 5*24*time.Hour)
	f.receivedOrder(t, "Passada", "62999990014", 5*24*time.Hour)
	f.receivedOrder(t, "Recente", "62999990015", 5*24*time.Hour)
	f.receivedOrder(t, "Sem fone", "123", 5*24*time.Hour)
	f.receivedOrder(t, "Outro", "62999990016", 5*24*time.Hour)
	newer, err := f.s.Checkout.Orders.Create(func(map[string]int, []orders.Order) (orders.Order, error) {
		return orders.Order{Buyer: orders.Buyer{Name: "Outro", Phone: "62999990016"}, Shipping: orders.Shipping{ServiceID: 17}}, nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.s.Checkout.Orders.Update(newer.ID, func(o *orders.Order) {
		o.Status, o.PaidAt, o.CreatedAt = orders.StatusPaid, f.now.Add(-time.Hour), f.now.Add(-time.Hour)
	}); err != nil {
		t.Fatal(err)
	}
	conv := func(phone string, state conversations.State, at time.Time, system string) {
		_, _, err := f.s.PostSale.Conversations.Create(func([]conversations.Conversation) (conversations.Conversation, bool) {
			c := conversations.Conversation{Phone: phone, State: state, OrderNumber: 1, SentAt: at, WindowEndsAt: at.Add(12 * time.Hour),
				Messages: []conversations.Message{conversations.NewMessage(conversations.RoleAssistant, "oi", conversations.MsgSent, at)}}
			if system != "" {
				c.Messages = append(c.Messages, conversations.NewMessage(conversations.RoleSystem, system, conversations.MsgReceived, at))
			}
			return c, true
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	old := f.now.Add(-20 * 24 * time.Hour)
	conv("5562999990013", conversations.StateHuman, old, "")
	conv("5562999990014", conversations.StateClosed, f.now.Add(-5*24*time.Hour), "IA passou para você: troca de carta")
	conv("5562999990015", conversations.StateClosed, f.now.Add(-2*time.Hour), "")
	// Conversas criadas agora: tira a regra das 24 h das que não são "Recente".
	all, _ := f.s.PostSale.Conversations.List()
	for _, c := range all {
		if c.Phone == "5562999990015" {
			continue
		}
		if _, err := f.s.PostSale.Conversations.Transact(c.ID, func(cv *conversations.Conversation) error { cv.CreatedAt = old; return nil }); err != nil {
			t.Fatal(err)
		}
	}
	p := f.reviewPreview(t)
	if p.Ready != 1 || p.Items[0].FirstName != "Pronta" {
		t.Fatalf("prontos %+v", p.Items)
	}
	want := map[string]int{reasonLeft: 1, reasonRefund: 1, reasonHuman: 1, reasonHandoff: 1, reasonRecent: 1, reasonBadPhone: 1, reasonNewerOrder: 1}
	if fmt.Sprint(p.ByReason) != fmt.Sprint(want) || p.LeftOut != 7 {
		t.Fatalf("motivos %v", p.ByReason)
	}
}

func reviewNames(items []outboxItem) []string {
	var names []string
	for _, it := range items {
		names = append(names, it.FirstName)
	}
	return names
}

func TestReviewRoundCapAndFailures(t *testing.T) {
	f := reviewServer(t, true)
	for i := range 17 {
		f.receivedOrder(t, fmt.Sprintf("Cliente%d", i), fmt.Sprintf("629999901%02d", i), time.Duration(3+i)*24*time.Hour)
	}
	// 1 por rodada, mesmo com 17 prontos.
	items := reviewItems(f.claim(t))
	if len(items) != 1 || items[0].FirstName != "Cliente0" {
		t.Fatalf("rodada %v", reviewNames(items))
	}
	// Com um item ainda com o Atendente, a rodada seguinte não leva outro.
	if got := reviewItems(f.claim(t)); len(got) != 0 {
		t.Fatalf("segundo item com um em andamento: %v", reviewNames(got))
	}
	// Não mandou (conversa no Humano): volta em 3 dias, e não conta como envio.
	if rec := f.agentPost(t, "/api/postsale/agent/outbox/"+items[0].ID+"/failed", map[string]any{"error": "conversa na lista Humano"}); rec.Code != http.StatusOK {
		t.Fatalf("failed %d %s", rec.Code, rec.Body.String())
	}
	next := reviewItems(f.claim(t))
	if len(next) != 1 || next[0].FirstName != "Cliente1" {
		t.Fatalf("depois do Humano %v", reviewNames(next))
	}
	// Número sem WhatsApp: nunca mais.
	if rec := f.agentPost(t, "/api/postsale/agent/outbox/"+next[0].ID+"/failed", map[string]any{"error": "sem WhatsApp", "permanent": true}); rec.Code != http.StatusOK {
		t.Fatalf("failed %d %s", rec.Code, rec.Body.String())
	}
	if rec := f.agentPost(t, "/api/postsale/agent/outbox/v.nada.6299990000/delivered", nil); rec.Code == http.StatusOK {
		t.Fatalf("id falso aceito")
	}
	if got := reviewItems(f.claim(t)); len(got) != 1 || got[0].FirstName != "Cliente2" {
		t.Fatalf("terceira %v", reviewNames(got))
	}
	if p := f.reviewPreview(t); p.PerRound != 1 || p.GapMin != 12 || p.Hours != "09h às 21h" {
		t.Fatalf("ritmo %+v", p)
	}
}

func TestReviewTwelveMinutesBetweenSends(t *testing.T) {
	f := reviewServer(t, true)
	for i := range 6 {
		f.receivedOrder(t, fmt.Sprintf("Cliente%d", i), fmt.Sprintf("629999902%02d", i), time.Duration(3+i)*24*time.Hour)
	}
	start := f.now
	sent := 0
	var sentAt []time.Time
	// Atendente a cada 10 min por 1 hora, confirmando cada envio: sai no máximo 1 a
	// cada 12 min, contado do último envio confirmado.
	for step := 0; step <= 6; step++ {
		f.now = start.Add(time.Duration(step) * 10 * time.Minute)
		items := reviewItems(f.claim(t))
		if len(items) > 1 {
			t.Fatalf("rodada com %d itens", len(items))
		}
		for _, it := range items {
			if rec := f.agentPost(t, "/api/postsale/agent/outbox/"+it.ID+"/delivered", nil); rec.Code != http.StatusOK {
				t.Fatalf("delivered %d", rec.Code)
			}
			sent++
			sentAt = append(sentAt, f.now)
		}
	}
	for i := 1; i < len(sentAt); i++ {
		if gap := sentAt[i].Sub(sentAt[i-1]); gap < postsale.ReviewGap {
			t.Fatalf("intervalo de %v entre envios %v", gap, sentAt)
		}
	}
	// 14:00, 14:20, 14:40, 15:00 (rodadas de 10 min, 12 min mínimo).
	if sent != 4 {
		t.Fatalf("enviados %d em 1 hora: %v", sent, sentAt)
	}
	// Exato: 11 min depois do último envio, não; 12 min, sim.
	last := sentAt[len(sentAt)-1]
	f.now = last.Add(11 * time.Minute)
	if got := reviewItems(f.claim(t)); len(got) != 0 {
		t.Fatalf("11 min: %v", reviewNames(got))
	}
	p := f.reviewPreview(t)
	if p.LastSent == nil || !p.LastSent.Equal(last) || p.NextSlot == nil || !p.NextSlot.Equal(last.Add(postsale.ReviewGap)) {
		t.Fatalf("preview %+v", p)
	}
	f.now = last.Add(12 * time.Minute)
	if got := reviewItems(f.claim(t)); len(got) != 1 {
		t.Fatalf("12 min: %v", reviewNames(got))
	}
}

func TestReviewOnlyNineToTwentyOne(t *testing.T) {
	f := reviewServer(t, true)
	f.receivedOrder(t, "Cliente", "62999990301", 3*24*time.Hour)
	day := func(h, m int) time.Time {
		return time.Date(f.now.Year(), f.now.Month(), f.now.Day(), h, m, 0, 0, saoPaulo)
	}
	for _, at := range []time.Time{day(8, 30), day(21, 0), day(21, 50)} {
		f.now = at
		if got := reviewItems(f.claim(t)); len(got) != 0 {
			t.Fatalf("%s: %v", at.Format("15:04"), reviewNames(got))
		}
	}
	f.now = day(21, 50)
	if p := f.reviewPreview(t); p.NextSlot == nil || !p.NextSlot.Equal(day(9, 0).AddDate(0, 0, 1)) {
		t.Fatalf("próximo %+v", p.NextSlot)
	}
	f.now = day(9, 0).AddDate(0, 0, 1)
	if got := reviewItems(f.claim(t)); len(got) != 1 {
		t.Fatalf("9h: %v", reviewNames(got))
	}
}
