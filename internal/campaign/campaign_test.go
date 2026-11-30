package campaign

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"opdeals/internal/consent"
)

var (
	zone = time.FixedZone("GOI", -3*3600)
	noon = time.Date(2026, 12, 10, 12, 0, 0, 0, zone)
)

const bigCap = 100000

type fakeFacts struct {
	human             map[string]bool
	talk              map[string]time.Time
	template, quality string
	err               map[string]error
}

func okFacts() *fakeFacts {
	return &fakeFacts{human: map[string]bool{}, talk: map[string]time.Time{}, template: TemplateApproved, quality: QualityGreen, err: map[string]error{}}
}
func (f *fakeFacts) Human(p string) (bool, error)               { return f.human[p], f.err["human"] }
func (f *fakeFacts) LastTalk(p string) (time.Time, error)       { return f.talk[p], f.err["talk"] }
func (f *fakeFacts) TemplateStatus(_, _ string) (string, error) { return f.template, f.err["template"] }
func (f *fakeFacts) Quality() (string, error)                   { return f.quality, f.err["quality"] }

type fixture struct {
	s       *Store
	consent *consent.Store
	facts   *fakeFacts
	path    string
}

func phoneN(i int) string { return fmt.Sprintf("55629888%05d", i) }

func newFixture(t *testing.T, people int) *fixture {
	t.Helper()
	dir := t.TempDir()
	cs := consent.NewStore(filepath.Join(dir, "consents.json"))
	for i := range people {
		if err := cs.Accept(phoneN(i), consent.SourceCheckout, "checkout-2", i, noon.Add(-100*24*time.Hour)); err != nil {
			t.Fatal(err)
		}
	}
	path := filepath.Join(dir, "campaigns.json")
	return &fixture{NewStore(path, cs, zone), cs, okFacts(), path}
}

func preview() Preview {
	return Preview{Template: "novidade", Language: "pt_BR", Text: "Chegou!", ImageURL: "https://x/a.jpg", ImageSHA256: "aa", Max: 100, UnitCents: 40}
}

func (f *fixture) approved(t *testing.T, p Preview, now time.Time) string {
	t.Helper()
	c, err := f.s.Create(p, now)
	if err != nil {
		t.Fatal(err)
	}
	f.approve(t, c.ID, now)
	return c.ID
}

func (f *fixture) approve(t *testing.T, id string, now time.Time) {
	t.Helper()
	token, _, err := f.s.Ask(id, now)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.s.Approve(id, token, now); err != nil {
		t.Fatal(err)
	}
}

func (f *fixture) next(t *testing.T, id string, now time.Time) (*Recipient, string) {
	t.Helper()
	r, why, err := f.s.Next(id, f.facts, bigCap, now)
	if err != nil {
		t.Fatal(err)
	}
	if (r == nil) == (why == "") {
		t.Fatalf("ou libera ou diz por quê: %+v %q", r, why)
	}
	return r, why
}

func (f *fixture) state(t *testing.T, id string) Campaign {
	t.Helper()
	all, err := f.s.load()
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range all {
		if c.ID == id {
			return c
		}
	}
	t.Fatal("sumiu")
	return Campaign{}
}

func TestApprovalIsForTheExactPreview(t *testing.T) {
	f := newFixture(t, 2)
	c, _ := f.s.Create(preview(), noon)
	if r, _ := f.next(t, c.ID, noon); r != nil {
		t.Fatal("rascunho não envia")
	}
	token, _, _ := f.s.Ask(c.ID, noon)
	if raw, _ := os.ReadFile(f.path); strings.Contains(string(raw), token) {
		t.Fatal("o código não fica gravado")
	}
	for _, bad := range []string{"", "errado", hashOf(token)} {
		if _, err := f.s.Approve(c.ID, bad, noon); !errors.Is(err, ErrApproval) {
			t.Fatalf("código %q: %v", bad, err)
		}
	}
	if r, _ := f.next(t, c.ID, noon); r != nil {
		t.Fatal("esperando aprovação não envia")
	}
	changes := map[string]func(*Preview){
		"texto": func(p *Preview) { p.Text += "!" }, "imagem": func(p *Preview) { p.ImageURL += "?" },
		"arquivo da imagem": func(p *Preview) { p.ImageSHA256 = "bb" }, "quantidade": func(p *Preview) { p.Max++ },
		"custo": func(p *Preview) { p.UnitCents++ }, "modelo": func(p *Preview) { p.Template += "2" }, "idioma": func(p *Preview) { p.Language = "en" },
	}
	for name, change := range changes {
		token, _, err := f.s.Ask(c.ID, noon)
		if err != nil {
			t.Fatal(err)
		}
		p := preview()
		change(&p)
		if _, err := f.s.Edit(c.ID, p); err != nil {
			t.Fatal(err)
		}
		if _, err := f.s.Approve(c.ID, token, noon); !errors.Is(err, ErrApproval) {
			t.Fatalf("%s mudou depois do pedido: %v", name, err)
		}
		f.approve(t, c.ID, noon)
		q := p
		change(&q)
		if _, err := f.s.Edit(c.ID, q); err != nil {
			t.Fatal(err)
		}
		if r, _ := f.next(t, c.ID, noon); r != nil {
			t.Fatalf("%s mudou depois de aprovada", name)
		}
	}
	// Arquivo mexido à mão: a prévia não bate com a aprovada.
	id := f.approved(t, preview(), noon)
	raw, _ := os.ReadFile(f.path)
	if err := os.WriteFile(f.path, []byte(strings.Replace(string(raw), `"quantidadeMaxima": 100`, `"quantidadeMaxima": 900`, -1)), 0o600); err != nil {
		t.Fatal(err)
	}
	if r, _ := f.next(t, id, noon); r != nil {
		t.Fatal("prévia diferente da aprovada não envia")
	}
}

func TestApprovalExpiresAndIsUsedOnce(t *testing.T) {
	f := newFixture(t, 1)
	c, _ := f.s.Create(preview(), noon)
	token, _, _ := f.s.Ask(c.ID, noon)
	if _, err := f.s.Approve(c.ID, token, noon.Add(approvalTTL+time.Second)); !errors.Is(err, ErrApproval) {
		t.Fatal("vencida")
	}
	if _, err := f.s.Approve(c.ID, token, noon.Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	if _, err := f.s.Pause(c.ID, "parei"); err != nil {
		t.Fatal(err)
	}
	if _, err := f.s.Approve(c.ID, token, noon.Add(time.Hour)); !errors.Is(err, ErrApproval) {
		t.Fatal("o mesmo código não reativa")
	}
	if r, _ := f.next(t, c.ID, noon); r != nil {
		t.Fatal("pausada não envia")
	}
}

func TestAudience(t *testing.T) {
	f := newFixture(t, 5)
	_ = f.consent.Leave(phoneN(0), consent.SourcePanel, noon) // saiu
	f.facts.human[phoneN(1)] = true                           // com o Jairo
	f.facts.talk[phoneN(2)] = noon.Add(-23 * time.Hour)       // falou ontem
	f.facts.talk[phoneN(3)] = noon.Add(-25 * time.Hour)       // falou antes
	id := f.approved(t, preview(), noon)
	var got []string
	for {
		r, _ := f.next(t, id, noon)
		if r == nil {
			break
		}
		got = append(got, r.Phone)
	}
	if len(got) != 2 || got[0] != phoneN(3) || got[1] != phoneN(4) {
		t.Fatalf("público = %v", got)
	}
	for _, kind := range []string{"human", "talk", "template", "quality"} {
		f := newFixture(t, 3)
		id := f.approved(t, preview(), noon)
		f.facts.err[kind] = errors.New("fora do ar")
		if r, _ := f.next(t, id, noon); r != nil || f.state(t, id).State != StateApproved {
			t.Fatalf("erro em %s: não envia e não derruba a aprovação", kind)
		}
	}
}

func TestOnePerPersonPerWeekAcrossCampaigns(t *testing.T) {
	f := newFixture(t, 1)
	first := f.approved(t, preview(), noon)
	if r, _ := f.next(t, first, noon); r == nil {
		t.Fatal("controle: a primeira sai")
	}
	for _, c := range []struct {
		after time.Duration
		ok    bool
	}{{0, false}, {personGap - time.Second, false}, {personGap, true}} {
		id := f.approved(t, preview(), noon.Add(c.after))
		if r, _ := f.next(t, id, noon.Add(c.after)); (r != nil) != c.ok {
			t.Fatalf("depois de %v: %v", c.after, r)
		}
	}
	if r, _ := f.next(t, first, noon.Add(30*24*time.Hour)); r != nil {
		t.Fatal("a mesma campanha nunca vai duas vezes para a mesma pessoa")
	}
}

func TestHoursBatchMaxAndCap(t *testing.T) {
	for _, c := range []struct {
		h, m int
		ok   bool
	}{{8, 59, false}, {9, 0, true}, {20, 59, true}, {21, 0, false}} {
		f := newFixture(t, 1)
		now := time.Date(2026, 12, 10, c.h, c.m, 0, 0, zone)
		id := f.approved(t, preview(), now)
		if r, _ := f.next(t, id, now.UTC()); (r != nil) != c.ok {
			t.Fatalf("%d:%02d: %v", c.h, c.m, r)
		}
	}

	f := newFixture(t, batchSize+5)
	id := f.approved(t, preview(), noon)
	n := 0
	for r, _ := f.next(t, id, noon); r != nil; r, _ = f.next(t, id, noon) {
		n++
		_, _ = f.s.Result(id, r.Key, SendSent, "m", false, noon)
	}
	if n != batchSize {
		t.Fatalf("lote = %d", n)
	}
	if r, _ := f.next(t, id, noon.Add(batchWindow)); r == nil {
		t.Fatal("passado o intervalo, segue")
	}

	f = newFixture(t, 5)
	p := preview()
	p.Max = 2
	id = f.approved(t, p, noon)
	f.next(t, id, noon)
	f.next(t, id, noon)
	if r, _ := f.next(t, id, noon); r != nil || f.state(t, id).State != StateDone {
		t.Fatal("passou da quantidade aprovada")
	}

	f = newFixture(t, 5)
	id = f.approved(t, preview(), noon) // 40 centavos cada
	for i, want := range []bool{true, true, false} {
		r, _, err := f.s.Next(id, f.facts, 100, noon)
		if err != nil || (r != nil) != want {
			t.Fatalf("teto de R$ 1,00, envio %d: %v %v", i, r, err)
		}
		if r != nil {
			_, _ = f.s.Result(id, r.Key, SendFailed, "", false, noon) // falha também conta no teto
		}
	}
	if r, _, _ := f.s.Next(id, f.facts, 0, noon); r != nil {
		t.Fatal("sem teto não envia")
	}
	if r, _, _ := f.s.Next(id, f.facts, 100, time.Date(2027, 1, 2, 12, 0, 0, 0, zone)); r == nil {
		t.Fatal("mês novo, teto novo")
	}
}

func TestMonthlyCapFromEnv(t *testing.T) {
	for in, want := range map[string]int64{"": 0, " ": 0, "abc": 0, "0": 0, "-5": 0, "NaN": 0, "Inf": 0, "999999999": 0, "100": 10000, "99,90": 9990, "1.5": 150} {
		if got := MonthlyCapCents(func(string) string { return in }); got != want {
			t.Fatalf("%q = %d, quero %d", in, got, want)
		}
	}
}

func TestRepeatedRoundNeverSendsTwice(t *testing.T) {
	f := newFixture(t, 4)
	id := f.approved(t, preview(), noon)
	seen := map[string]int{}
	var mu sync.Mutex
	var wg sync.WaitGroup
	for range 12 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			// Cada goroutine abre o arquivo de novo, como um servidor que reiniciou.
			r, _, err := f.s.Next(id, f.facts, bigCap, noon)
			if err == nil && r != nil {
				mu.Lock()
				seen[r.Key]++
				mu.Unlock()
			}
		}()
	}
	wg.Wait()
	again := NewStore(f.path, f.consent, zone)
	if r, _, _ := again.Next(id, f.facts, bigCap, noon.Add(time.Hour)); r != nil {
		t.Fatal("reserva sem resultado não volta depois de reiniciar")
	}
	if len(seen) != 4 {
		t.Fatalf("reservas = %v", seen)
	}
	for k, n := range seen {
		if n != 1 {
			t.Fatalf("%s saiu %d vezes", k, n)
		}
	}
}

func TestAutoPause(t *testing.T) {
	send := func(t *testing.T, f *fixture, id string, st SendStatus, blocked bool) {
		t.Helper()
		r, why := f.next(t, id, noon)
		if r == nil {
			t.Fatal(why)
		}
		if _, err := f.s.Result(id, r.Key, st, "m", blocked, noon); err != nil {
			t.Fatal(err)
		}
	}
	f := newFixture(t, 10)
	id := f.approved(t, preview(), noon)
	for i := range maxFailures {
		if f.state(t, id).State != StateApproved {
			t.Fatalf("parou cedo, em %d", i)
		}
		send(t, f, id, SendFailed, false)
	}
	if f.state(t, id).State != StatePaused {
		t.Fatal("falhas demais: pausa")
	}
	f.approve(t, id, noon.Add(time.Minute))
	if r, why := f.next(t, id, noon.Add(time.Minute)); r == nil {
		t.Fatalf("aprovada de novo, volta: %s", why)
	}

	f = newFixture(t, 3)
	id = f.approved(t, preview(), noon)
	send(t, f, id, SendFailed, true)
	if f.state(t, id).State != StatePaused {
		t.Fatal("bloqueio: pausa na hora")
	}

	for name, change := range map[string]func(*fakeFacts){
		"qualidade amarela":   func(x *fakeFacts) { x.quality = "YELLOW" },
		"qualidade que falta": func(x *fakeFacts) { x.quality = "" },
		"modelo pausado":      func(x *fakeFacts) { x.template = "PAUSED" },
	} {
		f := newFixture(t, 2)
		id := f.approved(t, preview(), noon)
		change(f.facts)
		if r, _ := f.next(t, id, noon); r != nil || f.state(t, id).State != StatePaused {
			t.Fatalf("%s: pausa", name)
		}
		f.facts = okFacts()
		if r, _ := f.next(t, id, noon); r != nil {
			t.Fatalf("%s: voltar pede aprovação", name)
		}
	}

	f = newFixture(t, 10)
	id = f.approved(t, preview(), noon)
	for range maxUnanswered {
		f.next(t, id, noon)
	}
	if r, _ := f.next(t, id, noon.Add(resultTimeout+time.Second)); r != nil || f.state(t, id).State != StatePaused {
		t.Fatal("envios sem resultado: pausa")
	}
}

func TestLeaveStopsAtOnceAndReport(t *testing.T) {
	f := newFixture(t, 4)
	id := f.approved(t, preview(), noon)
	var keys []string
	for _, st := range []SendStatus{SendRead, SendDelivered, SendFailed} {
		r, _ := f.next(t, id, noon)
		keys = append(keys, r.Phone)
		_, _ = f.s.Result(id, r.Key, SendSent, "m", false, noon)
		_, _ = f.s.Result(id, r.Key, st, "", false, noon)
		_, _ = f.s.Result(id, r.Key, SendSent, "", false, noon) // aviso atrasado não volta
	}
	if left, err := f.s.Inbound(keys[0], "quanto custa?", noon.Add(time.Hour)); left || err != nil {
		t.Fatal(left, err)
	}
	if left, err := f.s.Inbound(keys[1], "SAIR", noon.Add(time.Hour)); !left || err != nil {
		t.Fatal(left, err)
	}
	if left, err := f.s.Inbound(phoneN(3), "não quero mais receber isso", noon); !left || err != nil {
		t.Fatal("sai antes de receber", left, err)
	}
	if r, _ := f.next(t, id, noon.Add(2*time.Hour)); r != nil {
		t.Fatal("quem saiu não recebe")
	}
	rep, err := f.s.Report(id, []Sale{
		{keys[0], noon.Add(3 * 24 * time.Hour), 5000}, {keys[0], noon.Add(-time.Hour), 900},
		{keys[0], noon.Add(8 * 24 * time.Hour), 900}, {keys[2], noon.Add(time.Hour), 900}, {"outro", noon, 1},
	})
	if err != nil || rep.Sent != 2 || rep.Delivered != 2 || rep.Read != 1 || rep.Failed != 1 || rep.Replies != 1 || rep.Left != 1 ||
		rep.Sales != 1 || rep.SalesBRL != 5000 || rep.CostCents != 120 {
		t.Fatalf("%+v %v", rep, err)
	}
}

func TestLeaveAndYesWords(t *testing.T) {
	for _, s := range []string{"SAIR", "sair.", "Sair por favor", "Parar", "STOP", "não quero mais receber", "Nao quero receber mensagens",
		"me tira da lista por favor", "para de me mandar mensagem", "não me mandem mais nada", "Quero sair da lista 🙏", "descadastrar"} {
		if !IsLeave(s) {
			t.Errorf("devia sair: %q", s)
		}
	}
	for _, s := range []string{"", "vou sair agora, depois vejo", "quero cancelar o pedido", "não quero esse, tem outro?", "quando vai sair a coleção?",
		"parar na loja amanhã", "não recebi meu pedido", "quero receber", "a lista chegou", "não quero", "obrigado"} {
		if IsLeave(s) {
			t.Errorf("não é saída: %q", s)
		}
	}
	for _, s := range []string{"Sim", "sim!", "Quero sim 🩷", "pode mandar", "Claro"} {
		if !IsClearYes(s) {
			t.Errorf("é sim: %q", s)
		}
	}
	for _, s := range []string{"", "👍", "ok", "sim?", "não", "sim, mas depois", "talvez", "quero saber o preço", "não quero", "pode ser"} {
		if IsClearYes(s) {
			t.Errorf("não é sim claro: %q", s)
		}
	}
}

func TestInvalidPreviewAndBrokenFile(t *testing.T) {
	f := newFixture(t, 1)
	for _, change := range []func(*Preview){
		func(p *Preview) { p.Template = " " }, func(p *Preview) { p.Text = "" }, func(p *Preview) { p.Max = 0 },
		func(p *Preview) { p.UnitCents = 0 }, func(p *Preview) { p.ImageSHA256 = "" }, func(p *Preview) { p.Max = 5001 },
	} {
		p := preview()
		change(&p)
		if _, err := f.s.Create(p, noon); !errors.Is(err, ErrInvalid) {
			t.Fatalf("%+v: %v", p, err)
		}
	}
	id := f.approved(t, preview(), noon)
	if err := os.WriteFile(f.path, []byte("{"), 0o600); err != nil {
		t.Fatal(err)
	}
	if r, _, err := f.s.Next(id, f.facts, bigCap, noon); r != nil || err == nil {
		t.Fatal("arquivo quebrado não envia")
	}
}

// Nada neste pacote fala com a internet, e o servidor ainda não o usa para enviar.
func TestNoSenderInThisPackage(t *testing.T) {
	for _, file := range []string{"campaign.go", "leave.go"} {
		body, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		if strings.Contains(string(body), `"net/http"`) || strings.Contains(string(body), "internal/whatsapp") {
			t.Fatalf("%s ganhou envio", file)
		}
	}
}
