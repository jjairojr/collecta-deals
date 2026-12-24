package api

// D-COB 4: notify, sendNtfy, markSkipped e wasSkipped, e o pós-venda em volta
// deles: o pedido sem candidato de oferta, o aviso de oferta para aprovar e a
// escolha do pitch. Tudo com dados inventados. Nada sai para a rede: o transporte
// falso só responde por ntfy.sh e recusa qualquer outro endereço.

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"opdeals/internal/conversations"
	"opdeals/internal/orders"
	"opdeals/internal/postsale"
)

const (
	dcobTopic = "topico-dcob4-inventado"
	dcobBuyer = "Carla Inventada"
	dcobPhone = "62911112222"
	dcobEmail = "carla.inventada@example.com"
	dcobCPF   = "52998224725"
)

type dcobNtfyCall struct {
	method, url, title, tags, body string
	deadline                       time.Duration
	hasDeadline                    bool
}

type dcobNtfy struct {
	mu      sync.Mutex
	calls   []dcobNtfyCall
	other   []string
	hold    chan struct{}
	entered chan struct{}
	closed  chan struct{}
}

type dcobBody struct{ closed chan struct{} }

func (b *dcobBody) Read([]byte) (int, error) { return 0, io.EOF }
func (b *dcobBody) Close() error             { b.closed <- struct{}{}; return nil }

// dcobFakeNtfy troca o transporte padrão por um falso. Ele grava cada aviso
// mandado ao ntfy.sh e recusa o resto, sem abrir conexão nenhuma.
func dcobFakeNtfy(t *testing.T, hold chan struct{}) *dcobNtfy {
	t.Helper()
	n := &dcobNtfy{hold: hold, entered: make(chan struct{}, 16), closed: make(chan struct{}, 16)}
	old := http.DefaultTransport
	t.Cleanup(func() { http.DefaultTransport = old })
	http.DefaultTransport = roundTrip(func(r *http.Request) (*http.Response, error) {
		if r.URL.Host != "ntfy.sh" {
			n.mu.Lock()
			n.other = append(n.other, r.URL.Host)
			n.mu.Unlock()
			return nil, errors.New("rede fora do teste")
		}
		body, _ := io.ReadAll(r.Body)
		c := dcobNtfyCall{method: r.Method, url: r.URL.String(), title: r.Header.Get("Title"), tags: r.Header.Get("Tags"), body: string(body)}
		if dl, ok := r.Context().Deadline(); ok {
			c.deadline, c.hasDeadline = time.Until(dl), true
		}
		n.mu.Lock()
		n.calls = append(n.calls, c)
		n.mu.Unlock()
		n.entered <- struct{}{}
		if n.hold != nil {
			<-n.hold
		}
		return &http.Response{StatusCode: http.StatusOK, Header: http.Header{}, Body: &dcobBody{closed: n.closed}, Request: r}, nil
	})
	return n
}

func (n *dcobNtfy) snapshot() ([]dcobNtfyCall, []string) {
	n.mu.Lock()
	defer n.mu.Unlock()
	return append([]dcobNtfyCall(nil), n.calls...), append([]string(nil), n.other...)
}

// waitClosed espera o aviso terminar: a resposta do ntfy fechada é o último passo.
func (n *dcobNtfy) waitClosed(t *testing.T, count int) {
	t.Helper()
	for i := 0; i < count; i++ {
		select {
		case <-n.closed:
		case <-time.After(3 * time.Second):
			calls, _ := n.snapshot()
			t.Fatalf("aviso %d de %d não terminou; chamadas = %+v", i+1, count, calls)
		}
	}
}

func dcobNoBuyerData(t *testing.T, where, text string) {
	t.Helper()
	for _, part := range []string{"Inventada", "911112222", "carla.", "example.com", dcobCPF} {
		if strings.Contains(text, part) {
			t.Errorf("%s tem dado do comprador (%q): %s", where, part, text)
		}
	}
}

func dcobOrder(t *testing.T, f *postSaleFixture, itemsBRL float64, optIn bool) orders.Order {
	t.Helper()
	return dcobOrderFrom(t, f, itemsBRL, optIn, dcobPhone)
}

func dcobOrderFrom(t *testing.T, f *postSaleFixture, itemsBRL float64, optIn bool, phone string) orders.Order {
	t.Helper()
	o, err := f.s.Checkout.Orders.Create(func(map[string]int, []orders.Order) (orders.Order, error) {
		return orders.Order{
			Lines:          []orders.Line{{SKU: teachSKU, Game: "onepiece", Kind: "single", Name: "Teach", Meta: "OP16 · OP16-080", Qty: 1, UnitBRL: itemsBRL}},
			Buyer:          orders.Buyer{Name: dcobBuyer, Email: dcobEmail, Phone: phone, CPF: dcobCPF},
			Shipping:       orders.Shipping{ServiceID: 17, PriceBRL: 12},
			Totals:         orders.Totals{ItemsBRL: itemsBRL, ShippingBRL: 12, TotalBRL: itemsBRL + 12},
			MarketingOptIn: optIn,
		}, nil
	})
	if err != nil {
		t.Fatal(err)
	}
	o, err = f.s.Checkout.Orders.Update(o.ID, func(o *orders.Order) {
		o.Status = orders.StatusPaid
		o.PaidAt = f.now.Add(-time.Hour)
	})
	if err != nil {
		t.Fatal(err)
	}
	return o
}

func dcobConversations(t *testing.T, f *postSaleFixture) []conversations.Conversation {
	t.Helper()
	all, err := f.s.PostSale.Conversations.List()
	if err != nil {
		t.Fatal(err)
	}
	return all
}

func TestDCOB4NotifyWithoutTopicCallsNobody(t *testing.T) {
	n := dcobFakeNtfy(t, nil)
	s := &Server{}
	s.notify("sem tópico", "não pode sair")
	s.PostSale.NtfyTopic = dcobTopic
	s.notify("com tópico", "sai")
	n.waitClosed(t, 1)
	time.Sleep(100 * time.Millisecond)
	calls, other := n.snapshot()
	if len(calls) != 1 || calls[0].title != "com tópico" || len(other) != 0 {
		t.Fatalf("chamadas = %+v, outros = %v; quero só o aviso com tópico", calls, other)
	}
}

func TestDCOB4NotifySendsTitleTagsAndTextToTheTopic(t *testing.T) {
	n := dcobFakeNtfy(t, nil)
	s := &Server{PostSale: PostSale{NtfyTopic: dcobTopic}}
	s.notify("Pós-venda: aprovar oferta", "Pedido #7 (Carla): oi")
	n.waitClosed(t, 1)
	calls, other := n.snapshot()
	if len(calls) != 1 || len(other) != 0 {
		t.Fatalf("chamadas = %+v, outros = %v", calls, other)
	}
	c := calls[0]
	want := dcobNtfyCall{method: http.MethodPost, url: "https://ntfy.sh/" + dcobTopic, title: "Pós-venda: aprovar oferta", tags: "speech_balloon", body: "Pedido #7 (Carla): oi"}
	if c.method != want.method || c.url != want.url || c.title != want.title || c.tags != want.tags || c.body != want.body {
		t.Fatalf("aviso = %+v; quero %+v", c, want)
	}
	// O prazo de 10 s do cliente fica como está; o teste só confere que existe.
	if !c.hasDeadline || c.deadline <= 9*time.Second || c.deadline > 10*time.Second {
		t.Fatalf("prazo = %v (tem = %v); quero o prazo de 10 s do cliente", c.deadline, c.hasDeadline)
	}
}

func TestDCOB4SendNtfyClosesTheAnswerBeforeReturning(t *testing.T) {
	n := dcobFakeNtfy(t, nil)
	if err := sendNtfy(dcobTopic, "título", "texto"); err != nil {
		t.Fatalf("err = %v; quero nil com resposta 200", err)
	}
	select {
	case <-n.closed:
	default:
		t.Fatal("a resposta do ntfy ficou aberta")
	}
}

func TestDCOB4NotifyDoesNotWaitForNtfy(t *testing.T) {
	hold := make(chan struct{})
	n := dcobFakeNtfy(t, hold)
	s := &Server{PostSale: PostSale{NtfyTopic: dcobTopic}}
	returned := make(chan struct{})
	go func() {
		s.notify("lento", "o ntfy demora")
		close(returned)
	}()
	select {
	case <-returned:
	case <-time.After(2 * time.Second):
		t.Error("notify esperou o ntfy responder")
	}
	select {
	case <-n.entered:
	case <-time.After(3 * time.Second):
		t.Fatal("o aviso nunca chegou ao ntfy")
	}
	close(hold)
	<-returned
	n.waitClosed(t, 1)
}

func TestDCOB4SkipMemoryStartsEmptyAndMarksOnlyThatOrder(t *testing.T) {
	s := &Server{}
	if s.wasSkipped("pedido-a") {
		t.Fatal("memória vazia já marcava o pedido")
	}
	s.markSkipped("pedido-a")
	if !s.wasSkipped("pedido-a") || s.wasSkipped("pedido-b") {
		t.Fatalf("depois de marcar a: a = %v, b = %v", s.wasSkipped("pedido-a"), s.wasSkipped("pedido-b"))
	}
	s.markSkipped("pedido-a")
	s.markSkipped("pedido-b")
	if !s.wasSkipped("pedido-a") || !s.wasSkipped("pedido-b") || s.wasSkipped("pedido-c") {
		t.Fatalf("depois de marcar b: a = %v, b = %v, c = %v", s.wasSkipped("pedido-a"), s.wasSkipped("pedido-b"), s.wasSkipped("pedido-c"))
	}
}

// Este pega a falta da trava só com -race.
func TestDCOB4SkipMemoryIsSafeAcrossGoroutines(t *testing.T) {
	s := &Server{}
	var wg sync.WaitGroup
	for g := 0; g < 8; g++ {
		wg.Add(1)
		go func(g int) {
			defer wg.Done()
			for i := 0; i < 100; i++ {
				id := fmt.Sprintf("pedido-%d-%d", g, i)
				s.markSkipped(id)
				_ = s.wasSkipped(id)
				_ = s.wasSkipped("pedido-comum")
			}
		}(g)
	}
	wg.Wait()
	for g := 0; g < 8; g++ {
		for i := 0; i < 100; i++ {
			if id := fmt.Sprintf("pedido-%d-%d", g, i); !s.wasSkipped(id) {
				t.Fatalf("%s se perdeu", id)
			}
		}
	}
}

func TestDCOB4OrderWithoutCandidateIsSkippedAndLogged(t *testing.T) {
	f := postSaleServer(t)
	o := dcobOrder(t, f, 5, true)
	out := captureStdout(t, func() { f.s.postSaleTick(context.Background()) })
	if all := dcobConversations(t, f); len(all) != 0 {
		t.Fatalf("conversas = %+v; quero nenhuma", all)
	}
	if !f.s.wasSkipped(o.ID) {
		t.Fatal("pedido sem candidato não ficou marcado")
	}
	if want := fmt.Sprintf("[POSVENDA] pedido #%d sem candidato de oferta\n", o.Number); !strings.Contains(out, want) {
		t.Fatalf("log = %q; quero %q", out, want)
	}
	dcobNoBuyerData(t, "log", out)
}

func TestDCOB4SkippedOrderIsNotOfferedAgainInTheSameRun(t *testing.T) {
	f := postSaleServer(t)
	o := dcobOrder(t, f, 5, true)
	f.s.postSaleTick(context.Background())
	if _, err := f.s.Checkout.Orders.Update(o.ID, func(o *orders.Order) {
		o.Lines[0].UnitBRL = 500
		o.Totals = orders.Totals{ItemsBRL: 500, ShippingBRL: 12, TotalBRL: 512}
	}); err != nil {
		t.Fatal(err)
	}
	f.s.postSaleTick(context.Background())
	if all := dcobConversations(t, f); len(all) != 0 {
		t.Fatalf("pedido marcado voltou a ganhar oferta: %+v", all)
	}
	// A marca vive só na memória: depois de reiniciar, o mesmo pedido já tem candidato.
	f.s.postSale.skipped = nil
	f.s.postSaleTick(context.Background())
	if all := dcobConversations(t, f); len(all) != 1 || all[0].OrderID != o.ID {
		t.Fatalf("depois de reiniciar: conversas = %+v; quero 1 do pedido", all)
	}
}

func TestDCOB4OrderWithoutCandidateDoesNotStopTheNextOne(t *testing.T) {
	f := postSaleServer(t)
	// O pedido sem candidato fica no meio, com telefones diferentes, para valer
	// em qualquer ordem da lista.
	b := dcobOrderFrom(t, f, 500, true, "62933334444")
	a := dcobOrderFrom(t, f, 5, true, "62955556666")
	c := dcobOrderFrom(t, f, 500, true, "62977778888")
	f.s.postSaleTick(context.Background())
	got := map[string]bool{}
	for _, conv := range dcobConversations(t, f) {
		got[conv.OrderID] = true
	}
	if len(got) != 2 || !got[b.ID] || !got[c.ID] {
		t.Fatalf("conversas = %v; quero as dos pedidos #%d e #%d", got, b.Number, c.Number)
	}
	if !f.s.wasSkipped(a.ID) || f.s.wasSkipped(b.ID) || f.s.wasSkipped(c.ID) {
		t.Fatalf("marcas: a = %v, b = %v, c = %v", f.s.wasSkipped(a.ID), f.s.wasSkipped(b.ID), f.s.wasSkipped(c.ID))
	}
}

func TestDCOB4DraftOfferWarnsTheOwnerWithFirstNameOnly(t *testing.T) {
	n := dcobFakeNtfy(t, nil)
	f := postSaleServer(t)
	f.s.PostSale.NtfyTopic = dcobTopic
	o := dcobOrder(t, f, 500, true)
	f.s.postSaleTick(context.Background())
	n.waitClosed(t, 1)
	all := dcobConversations(t, f)
	if len(all) != 1 || all[0].State != conversations.StateDraft {
		t.Fatalf("conversas = %+v; quero 1 rascunho", all)
	}
	calls, other := n.snapshot()
	if len(calls) != 1 || len(other) != 0 {
		t.Fatalf("chamadas = %+v, outros = %v", calls, other)
	}
	want := fmt.Sprintf("Pedido #%d (Carla): %s", o.Number, all[0].Pitch)
	if calls[0].title != "Pós-venda: aprovar oferta" || calls[0].body != want {
		t.Fatalf("aviso = %q / %q; quero %q", calls[0].title, calls[0].body, want)
	}
	dcobNoBuyerData(t, "aviso", calls[0].title+" "+calls[0].body)
	f.s.postSaleTick(context.Background())
	time.Sleep(100 * time.Millisecond)
	if calls, _ := n.snapshot(); len(calls) != 1 {
		t.Fatalf("a 2ª rodada avisou de novo: %+v", calls)
	}
}

func TestDCOB4AutoSendQueuesWithoutWarning(t *testing.T) {
	n := dcobFakeNtfy(t, nil)
	f := postSaleServer(t)
	f.s.PostSale.NtfyTopic = dcobTopic
	f.s.PostSale.AutoSend = true
	dcobOrder(t, f, 500, true)
	f.s.postSaleTick(context.Background())
	all := dcobConversations(t, f)
	if len(all) != 1 || all[0].State != conversations.StateQueued {
		t.Fatalf("conversas = %+v; quero 1 na fila", all)
	}
	time.Sleep(150 * time.Millisecond)
	if calls, other := n.snapshot(); len(calls) != 0 || len(other) != 0 {
		t.Fatalf("com envio automático não há o que aprovar: chamadas = %+v, outros = %v", calls, other)
	}
}

type dcobBrain struct {
	sku, pitch  string
	err         error
	got         postsale.PitchInput
	calls       int
	deadline    time.Duration
	hasDeadline bool
}

func (b *dcobBrain) Pitch(ctx context.Context, in postsale.PitchInput) (string, string, error) {
	b.calls++
	b.got = in
	if dl, ok := ctx.Deadline(); ok {
		b.deadline, b.hasDeadline = time.Until(dl), true
	}
	return b.sku, b.pitch, b.err
}

func (b *dcobBrain) Reply(context.Context, postsale.ReplyInput, postsale.Toolbox) (postsale.Reply, error) {
	return postsale.Reply{}, errors.New("não usado")
}

func TestDCOB4ChoosePitchKeepsTheBrainOnlyWhenItIsValid(t *testing.T) {
	cands := []postsale.Candidate{
		{Item: postsale.Item{SKU: "sku-a", Name: "Carta A Inventada", UnitBRL: 50}},
		{Item: postsale.Item{SKU: "sku-b", Name: "Carta B Inventada", UnitBRL: 60}},
	}
	o := orders.Order{
		Number: 9,
		Buyer:  orders.Buyer{Name: dcobBuyer, Email: dcobEmail, Phone: dcobPhone, CPF: dcobCPF},
		Lines:  []orders.Line{{SKU: teachSKU, Name: "Teach", Qty: 1, UnitBRL: 200}},
	}
	fallback := postsale.FallbackPitch(cands[0])
	cases := []struct {
		name      string
		brain     *dcobBrain
		wantSKU   string
		wantPitch string
	}{
		{"cérebro escolhe a 2ª", &dcobBrain{sku: "sku-b", pitch: "Leva a B"}, "sku-b", "Leva a B"},
		{"SKU fora da lista", &dcobBrain{sku: "sku-z", pitch: "Leva a Z"}, "sku-a", fallback},
		{"pitch vazio", &dcobBrain{sku: "sku-b"}, "sku-a", fallback},
		{"erro com resposta", &dcobBrain{sku: "sku-b", pitch: "Leva a B", err: errors.New("falha inventada")}, "sku-a", fallback},
		{"sem cérebro", nil, "sku-a", fallback},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			s := &Server{}
			if tc.brain != nil {
				s.PostSale.Brain = tc.brain
			}
			var got postsale.Candidate
			var pitch string
			captureStdout(t, func() { got, pitch = s.choosePitch(context.Background(), o, cands) })
			if got.SKU != tc.wantSKU || pitch != tc.wantPitch {
				t.Fatalf("escolha = %s / %q; quero %s / %q", got.SKU, pitch, tc.wantSKU, tc.wantPitch)
			}
			if tc.brain == nil {
				return
			}
			b := tc.brain
			if b.calls != 1 || b.got.FirstName != "Carla" || len(b.got.Candidates) != 2 || len(b.got.Bought) != 1 || b.got.Bought[0].SKU != teachSKU {
				t.Fatalf("entrada do cérebro = %+v (%d chamadas)", b.got, b.calls)
			}
			// O teto de agentTimeout fica como está; o teste só confere que vale.
			if !b.hasDeadline || b.deadline > agentTimeout || b.deadline < agentTimeout-5*time.Second {
				t.Fatalf("prazo do cérebro = %v (tem = %v); quero agentTimeout", b.deadline, b.hasDeadline)
			}
		})
	}
}
