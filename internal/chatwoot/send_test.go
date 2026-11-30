package chatwoot_test

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	. "opdeals/internal/chatwoot"
	"opdeals/internal/chatwootfake"
)

type sendCase struct {
	f    *chatwootfake.Server
	c    *Client
	s    *Sender
	path string
	ch   Channel
	mode string
	in   SendInput
	now  time.Time
}

func newSend(t *testing.T) *sendCase {
	f, c := fake(t)
	path := filepath.Join(t.TempDir(), "d", "enviadas.json")
	last := f.AddMessage(7, 0, "tem Jolteon?", noon.Add(-time.Minute).Unix())
	return &sendCase{f: f, c: c, path: path, ch: ChannelTest, mode: ModeTest, now: noon, in: SendInput{Conversation: 7, LastSeen: last, Text: "temos sim"},
		s: &Sender{Ledger: NewLedger(path), Busy: func(string, time.Time) (bool, error) { return false, nil }}}
}

func (s *sendCase) send() (Outcome, error) { return s.s.Send(ctx, s.c, s.ch, s.mode, s.in, s.now) }

// replies são as respostas ao cliente que chegaram ao Chatwoot.
func (s *sendCase) replies() (n int) {
	for _, w := range s.f.Writes() {
		if w.Body["private"] != true && strings.HasSuffix(w.Path, "/messages") {
			n++
		}
	}
	return n
}

func (s *sendCase) customer(text string, at time.Time) {
	s.in.LastSeen = s.f.AddMessage(7, 0, text, at.Unix())
}

func TestSendOnlyWhenEverythingIsRight(t *testing.T) {
	s := newSend(t)
	out, err := s.send()
	if err != nil || !out.Sent || s.replies() != 1 {
		t.Fatalf("%+v %v", out, err)
	}
	b := s.f.Writes()[0].Body
	if len(b) != 3 || b["private"] != false || b["message_type"] != "outgoing" || b["content"] != "temos sim" {
		t.Fatalf("só texto, sem modelo: %v", b)
	}
	all, _ := s.s.Ledger.All()
	if len(all) != 1 || all[0].Message == 0 {
		t.Fatalf("%+v", all)
	}
	if raw, _ := os.ReadFile(s.path); strings.Contains(string(raw), "8888") || strings.Contains(string(raw), "temos") {
		t.Fatalf("registro com dado de cliente: %s", raw)
	}
}

func TestSendRefusals(t *testing.T) {
	hours := func(h float64) int64 { return noon.Add(-time.Duration(h * float64(time.Hour))).Unix() }
	for name, c := range map[string]struct {
		set  func(*sendCase)
		want string
	}{
		"canal web":          {func(s *sendCase) { s.ch = ChannelWeb }, "não é o Chatwoot"},
		"canal desconhecido": {func(s *sendCase) { s.ch = ChannelNone }, "não é o Chatwoot"},
		"rascunho":           {func(s *sendCase) { s.mode = "" }, "modo rascunho"},
		"ao vivo não existe": {func(s *sendCase) { s.mode = "ao_vivo" }, "modo do Chatwoot desconhecido"},
		"travessão":          {func(s *sendCase) { s.in.Text = "temos — sim" }, "travessão"},
		"vazio":              {func(s *sendCase) { s.in.Text = "  " }, "vazio"},
		"longo":              {func(s *sendCase) { s.in.Text = strings.Repeat("a", MaxText+1) }, "longo"},
		"com uma pessoa":     {func(s *sendCase) { s.f.SetConversation(7, "status", "open") }, "com uma pessoa"},
		"resolvida":          {func(s *sendCase) { s.f.SetConversation(7, "status", "resolved") }, "com uma pessoa"},
		"com responsável": {func(s *sendCase) {
			s.f.SetConversation(7, "meta", map[string]any{"sender": map[string]any{"phone_number": testPhone}, "assignee": map[string]any{"id": 3}})
		}, "pessoa responsável"},
		"fora da janela":      {func(s *sendCase) { s.f.SetConversation(7, "can_reply", false) }, "janela de 24 horas"},
		"janela desconhecida": {func(s *sendCase) { s.f.SetConversation(7, "can_reply", nil) }, "janela de 24 horas"},
		"pós-venda":           {func(s *sendCase) { s.s.Busy = func(string, time.Time) (bool, error) { return true, nil } }, "pós-venda"},
		"Jairo respondeu":     {func(s *sendCase) { s.f.AddMessage(7, 1, "deixa comigo", hours(0.01)) }, "Jairo está cuidando"},
		"Jairo 11 h antes":    {func(s *sendCase) { s.f.AddMessage(7, 1, "oi", hours(11)) }, "Jairo está cuidando"},
		"modelo enviado":      {func(s *sendCase) { s.f.AddMessage(7, 3, "oi", hours(1)) }, "Jairo está cuidando"},
		"tipo desconhecido":   {func(s *sendCase) { s.f.AddMessage(7, 8, "oi", hours(1)) }, "Jairo está cuidando"},
		"sem tipo":            {func(s *sendCase) { s.f.AddRaw(7, map[string]any{"content": "?", "created_at": hours(1)}) }, "Jairo está cuidando"},
		"aviso feito por pessoa": {func(s *sendCase) {
			s.f.AddRaw(7, map[string]any{"message_type": 2, "sender_type": "User", "created_at": hours(1)})
		}, "Jairo está cuidando"},
		"cliente falso": {func(s *sendCase) {
			s.f.AddRaw(7, map[string]any{"message_type": 0, "sender_type": "User", "created_at": hours(1)})
		}, "Jairo está cuidando"},
		"mensagem nova":         {func(s *sendCase) { s.f.AddMessage(7, 0, "e o preço?", noon.Unix()) }, "chegou mensagem nova"},
		"sem última lida":       {func(s *sendCase) { s.in.LastSeen = 0 }, "chegou mensagem nova"},
		"cliente há 24 h":       {func(s *sendCase) { s.now = noon.Add(24 * time.Hour) }, "24 horas"},
		"sem confirmação antes": {func(s *sendCase) { _ = s.s.Ledger.Reserve(7, noon.Add(-11*time.Hour)) }, "sem confirmação"},
		"limite da hora": {func(s *sendCase) {
			for i := range PerHour {
				_ = s.s.Ledger.Reserve(7, noon.Add(-30*time.Minute))
				_ = s.s.Ledger.Confirm(7, int64(i+1))
			}
		}, "por hora"},
		"limite do dia": {func(s *sendCase) {
			for i := range PerDay {
				_ = s.s.Ledger.Reserve(50, noon.Add(-20*time.Hour))
				_ = s.s.Ledger.Confirm(50, int64(i+1))
			}
		}, "do dia"},
	} {
		s := newSend(t)
		c.set(s)
		out, err := s.send()
		if err != nil || out.Sent || !strings.Contains(out.Reason, c.want) || s.replies() != 0 {
			t.Errorf("%s: %+v %v, escritas %d", name, out, err, s.replies())
		}
	}
	for name, set := range map[string]func(*sendCase){
		"outro telefone":        func(s *sendCase) { s.in.Conversation = 8 },
		"outra caixa":           func(s *sendCase) { s.in.Conversation = 9 },
		"não existe":            func(s *sendCase) { s.in.Conversation = 999 },
		"chatwoot fora":         func(s *sendCase) { s.f.Status = 500 },
		"registro ilegível":     func(s *sendCase) { _ = os.MkdirAll(s.path, 0o755) },
		"pós-venda sem leitura": func(s *sendCase) { s.s.Busy = func(string, time.Time) (bool, error) { return false, errors.New("x") } },
		"sem pós-venda":         func(s *sendCase) { s.s.Busy = nil },
		"sem token do robô": func(s *sendCase) {
			s.c = NewClient(s.f.URL, ConfigFrom(func(n string) string {
				if n == EnvBotToken {
					return ""
				}
				return chatwootfake.Env(n)
			}))
		},
	} {
		for _, ch := range []Channel{ChannelTest, ChannelChatwoot} {
			s := newSend(t)
			s.ch = ch
			set(s)
			if out, err := s.send(); err == nil || out.Sent || s.replies() != 0 {
				t.Errorf("%s (%s): %+v", name, ch, out)
			}
		}
	}
}

func TestSendAllowsOldHumanAndNotes(t *testing.T) {
	s := newSend(t)
	s.f.AddMessage(7, 1, "ontem", noon.Add(-13*time.Hour).Unix())
	s.f.AddRaw(7, map[string]any{"message_type": 1, "private": true, "sender_type": "User", "content": "nota", "created_at": noon.Add(-time.Hour).Unix()})
	s.f.AddMessage(7, 2, "aviso", noon.Add(-time.Hour).Unix())
	if out, err := s.send(); err != nil || !out.Sent {
		t.Fatalf("%+v %v", out, err)
	}
}

func TestSendTwoBalloonsThenWaits(t *testing.T) {
	s := newSend(t)
	for i, c := range []struct {
		text, want string
		sent       bool
	}{{"um", "", true}, {"um", "NÃO repita", false}, {"dois", "", true}, {"três", "2 balões", false}} {
		s.in.Text = c.text
		s.now = s.now.Add(time.Second)
		out, err := s.send()
		if err != nil || out.Sent != c.sent || !strings.Contains(out.Reason, c.want) {
			t.Fatalf("%d: %+v %v", i, out, err)
		}
	}
	s.customer("legal", s.now)
	s.in.Text = "três"
	if out, _ := s.send(); !out.Sent || s.replies() != 3 {
		t.Fatalf("%+v", out)
	}
}

func TestUnsureSendStops(t *testing.T) {
	s := newSend(t)
	s.f.DropWrites(true)
	out, err := s.send()
	if err != nil || out.Sent || !strings.Contains(out.Reason, "NÃO mande de novo") {
		t.Fatalf("%+v %v", out, err)
	}
	s.f.DropWrites(false)
	for range 3 {
		if out, _ = s.send(); out.Sent {
			t.Fatal("repetiu um envio que pode ter saído")
		}
	}
	// Sem o registro, a mensagem que saiu conta como de pessoa.
	s.s.Ledger = NewLedger(filepath.Join(t.TempDir(), "outro.json"))
	if out, _ = s.send(); out.Sent || !strings.Contains(out.Reason, "Jairo") || s.replies() != 1 {
		t.Fatalf("%+v %d", out, s.replies())
	}
}

func TestSendOneAtATime(t *testing.T) {
	s := newSend(t)
	var wg sync.WaitGroup
	for range 8 {
		wg.Go(func() { _, _ = s.send() })
	}
	wg.Wait()
	if s.replies() != 1 {
		t.Fatalf("o mesmo texto ao mesmo tempo sai uma vez: %d", s.replies())
	}
}

func TestChannelForIsAlwaysOne(t *testing.T) {
	cfg := ConfigFrom(chatwootfake.Env)
	for ch, want := range map[Channel][2]Channel{ChannelWeb: {ChannelWeb, ChannelWeb}, ChannelChatwoot: {ChannelChatwoot, ChannelChatwoot},
		ChannelTest: {ChannelChatwoot, ChannelWeb}, ChannelNone: {ChannelNone, ChannelNone}} {
		if a, b := ch.For("6288887777", cfg), ch.For("6299990001", cfg); a != want[0] || b != want[1] {
			t.Errorf("%s: %s %s", ch, a, b)
		}
	}
	if ChannelTest.For("", cfg) != ChannelWeb || ChannelTest.For("6288887777", Config{}) != ChannelWeb {
		t.Error("sem lista de teste, o Web atende")
	}
}

func TestHumanOpensOnlyTestConversation(t *testing.T) {
	s := newSend(t)
	s.f.StuckStatus = true
	if s.c.Human(ctx, 7) == nil {
		t.Fatal("situação que não mudou é erro")
	}
	s = newSend(t)
	if err := s.c.Human(ctx, 7); err != nil {
		t.Fatal(err)
	}
	if w := s.f.Writes(); len(w) != 1 || !strings.HasSuffix(w[0].Path, "/conversations/7/toggle_status") || w[0].Body["status"] != "open" {
		t.Fatalf("%+v", w)
	}
	if err := s.c.Human(ctx, 8); !errors.Is(err, ErrNotFound) || len(s.f.Writes()) != 1 {
		t.Fatalf("%v", err)
	}
	if out, _ := s.send(); out.Sent {
		t.Fatal("depois de passar, o robô cala")
	}
}

func TestLedgerForgetsOld(t *testing.T) {
	l := NewLedger(filepath.Join(t.TempDir(), "l.json"))
	_ = l.Reserve(1, noon.Add(-31*24*time.Hour))
	_ = l.Reserve(2, noon)
	if all, err := l.All(); err != nil || len(all) != 1 || all[0].Conversation != 2 {
		t.Fatalf("%+v %v", all, err)
	}
	if l.Confirm(3, 1) == nil {
		t.Fatal("sem reserva não confirma")
	}
}
