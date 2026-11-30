package consent

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

var t0 = time.Date(2026, 11, 30, 12, 0, 0, 0, time.UTC)

func active(t *testing.T, s *Store, phone string) bool {
	t.Helper()
	ok, err := s.Active(phone)
	if err != nil {
		t.Fatal(err)
	}
	return ok
}

func TestLastChoiceWins(t *testing.T) {
	s := NewStore(filepath.Join(t.TempDir(), "c.json"))
	const phone = "(62) 99999-0001"
	if active(t, s, phone) {
		t.Fatal("quem nunca aceitou está fora")
	}
	steps := []struct {
		do   func() error
		want bool
	}{
		{func() error { return s.Accept(phone, SourceCheckout, "checkout-2", 7, t0) }, true},
		{func() error { return s.Leave("+55 62 99999-0001", SourceChat, t0.Add(time.Hour)) }, false},
		{func() error { return s.Leave(phone, SourcePanel, t0.Add(2*time.Hour)) }, false},
		{func() error { return s.Accept("556299990001", SourceCheckout, "checkout-2", 9, t0.Add(3*time.Hour)) }, true},
		{func() error { return s.Accept(phone, SourceCheckout, "checkout-2", 10, t0.Add(4*time.Hour)) }, true},
	}
	for i, st := range steps {
		if err := st.do(); err != nil {
			t.Fatal(err)
		}
		// Com 55, sem 55, com e sem o nono dígito: a mesma pessoa.
		for _, same := range []string{phone, "5562999990001", "6299990001", "62 9 9999 0001"} {
			if active(t, s, same) != st.want {
				t.Fatalf("passo %d, %s: ativo != %v", i, same, st.want)
			}
		}
	}
	all, err := s.load()
	if err != nil || len(all) != 1 || len(all[0].Events) != 3 {
		t.Fatalf("um contato, sem repetir a mesma escolha: %+v %v", all, err)
	}
	ev := all[0].Events
	if ev[0].Order != 7 || ev[0].Version != "checkout-2" || ev[0].Source != SourceCheckout || !ev[0].At.Equal(t0) ||
		ev[1].Action != ActionLeave || ev[1].Version != "" || !ev[1].At.Equal(t0.Add(time.Hour)) {
		t.Fatalf("data, origem e versão: %+v", ev)
	}
}

func TestNewTextIsANewAcceptance(t *testing.T) {
	s := NewStore(filepath.Join(t.TempDir(), "c.json"))
	for _, v := range []string{"checkout-1", "checkout-2"} {
		if err := s.Accept("62999990001", SourceCheckout, v, 1, t0); err != nil {
			t.Fatal(err)
		}
	}
	sum, err := s.Summary()
	if err != nil || sum.Active != 1 || sum.ByText["checkout-2"] != 1 || sum.ByText["checkout-1"] != 0 {
		t.Fatalf("vale o texto mais novo: %+v %v", sum, err)
	}
}

func TestRefusesBadInput(t *testing.T) {
	s := NewStore(filepath.Join(t.TempDir(), "c.json"))
	for _, p := range []string{"", "123", "ig:fulano", "+1 415 555 2671 000", "00000000000"} {
		if err := s.Accept(p, SourceCheckout, "checkout-2", 1, t0); !errors.Is(err, ErrPhone) {
			t.Fatalf("%q: %v", p, err)
		}
	}
	if err := s.Accept("62999990001", SourceCheckout, "inventada", 1, t0); !errors.Is(err, ErrVersion) {
		t.Fatal(err)
	}
	if err := s.Accept("62999990001", SourcePanel, "checkout-2", 1, t0); !errors.Is(err, ErrSource) {
		t.Fatal("o painel não aceita por ninguém")
	}
	if err := s.Leave("62999990001", "outra", t0); !errors.Is(err, ErrSource) {
		t.Fatal(err)
	}
}

func TestSummaryCountsWithoutPhones(t *testing.T) {
	path := filepath.Join(t.TempDir(), "c.json")
	s := NewStore(path)
	_ = s.Accept("62999990001", SourceCheckout, "checkout-2", 1, t0)
	_ = s.Accept("62999990002", SourceChat, "checkout-2", 0, t0)
	_ = s.Accept("62999990003", SourceCheckout, "checkout-2", 2, t0)
	_ = s.Leave("62999990003", SourceChat, t0)
	_ = s.Leave("62999990004", SourcePanel, t0) // nunca aceitou
	sum, err := s.Summary()
	if err != nil || sum.Active != 2 || sum.Left != 2 || sum.BySource[SourceChat] != 1 || sum.BySource[SourceCheckout] != 1 {
		t.Fatalf("%+v %v", sum, err)
	}
	info, err := os.Stat(path)
	if err != nil || info.Mode().Perm() != 0o600 {
		t.Fatalf("arquivo só do servidor: %v %v", info.Mode(), err)
	}
}

func TestBrokenFileIsAnErrorNotAnEmptyList(t *testing.T) {
	path := filepath.Join(t.TempDir(), "c.json")
	if err := os.WriteFile(path, []byte("{"), 0o600); err != nil {
		t.Fatal(err)
	}
	s := NewStore(path)
	if err := s.Accept("62999990001", SourceCheckout, "checkout-2", 1, t0); err == nil {
		t.Fatal("arquivo quebrado não pode ser regravado por cima")
	}
	if body, _ := os.ReadFile(path); string(body) != "{" {
		t.Fatal("o arquivo ficou como estava")
	}
}

// O texto que o cliente lê no site é o mesmo que a versão gravada diz que ele leu.
func TestSiteShowsTheTextOfItsVersion(t *testing.T) {
	body, err := os.ReadFile("../../storefront/lib/marketing.ts")
	if err != nil {
		t.Fatal(err)
	}
	const version = "checkout-2"
	for _, want := range []string{`"` + version + `"`, `"` + Texts[version] + `"`} {
		if !strings.Contains(string(body), want) {
			t.Fatalf("storefront/lib/marketing.ts não tem %s", want)
		}
	}
}

func TestLateAcceptDoesNotUndoANewerLeave(t *testing.T) {
	s := NewStore(filepath.Join(t.TempDir(), "c.json"))
	const phone = "62999990001"
	if err := s.Leave(phone, SourceChat, t0.Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	for range 2 { // gravado com atraso, e de novo
		if err := s.Accept(phone, SourceCheckout, "checkout-2", 5, t0); err != nil {
			t.Fatal(err)
		}
	}
	if active(t, s, phone) {
		t.Fatal("a saída é mais nova que o aceite atrasado")
	}
	all, _ := s.load()
	if len(all) != 1 || len(all[0].Events) != 2 || all[0].Events[0].Action != ActionAccept || !all[0].Events[0].At.Equal(t0) {
		t.Fatalf("em ordem do tempo, sem repetir: %+v", all)
	}
	if err := s.Accept(phone, SourceCheckout, "checkout-2", 6, t0.Add(2*time.Hour)); err != nil || !active(t, s, phone) {
		t.Fatal("aceite novo, depois da saída, volta")
	}
}

func TestImportOldAcceptances(t *testing.T) {
	path := filepath.Join(t.TempDir(), "c.json")
	s := NewStore(path)
	day := func(n int) time.Time { return t0.Add(time.Duration(n-30) * 24 * time.Hour) }
	_ = s.Accept("62999990001", SourceCheckout, "checkout-2", 20, day(30)) // já está, com texto novo
	_ = s.Accept("62999990002", SourceCheckout, "checkout-2", 21, day(29))
	_ = s.Leave("62999990002", SourceChat, day(30))  // aceitou e saiu
	_ = s.Leave("62999990003", SourcePanel, day(28)) // saiu sem ter aceitado
	list := []Old{
		{"62999990004", "checkout-1", 9, day(12)}, // duas compras da mesma pessoa, fora de ordem
		{"(62) 99999-0004", "checkout-1", 5, day(10)},
		{"5562999990005", "checkout-1", 6, day(11)},
		{"62999990001", "checkout-1", 4, day(9)}, // já ativo: entra só no histórico
		{"62999990002", "checkout-1", 3, day(8)},
		{"62999990003", "checkout-1", 7, day(29)}, // pedido mais novo que a saída: fica fora mesmo assim
		{"123", "checkout-1", 8, day(12)},
		{"62999990006", "checkout-1", 10, time.Time{}},
		{"62999990007", "", 11, day(30)},
		{"62999990008", "inventada", 12, day(30)},
	}
	before, _ := os.ReadFile(path)
	dry, err := s.Import(list, false)
	if after, _ := os.ReadFile(path); err != nil || string(after) != string(before) {
		t.Fatalf("sem aplicar não grava: %v", err)
	}
	want := ImportResult{Before: 1, Orders: 10, Added: 2, Already: 1, LeftOut: 2, BadPhone: 1, NoDate: 1, NoText: 2, After: 3}
	if dry != want {
		t.Fatalf("contagem:\n%+v\n%+v", dry, want)
	}
	if got, err := s.Import(list, true); err != nil || got != want {
		t.Fatalf("aplicada igual à prévia: %+v %v", got, err)
	}
	for phone, ok := range map[string]bool{"62999990001": true, "62999990002": false, "62999990003": false, "62999990004": true,
		"62999990005": true, "62999990006": false, "62999990007": false, "62999990008": false} {
		if active(t, s, phone) != ok {
			t.Fatalf("%s ativo != %v", phone, ok)
		}
	}
	all, _ := s.load()
	for _, c := range all {
		switch c.Key {
		case "6299990004":
			if len(c.Events) != 1 || !c.Events[0].At.Equal(day(10)) || c.Events[0].Order != 5 || c.Events[0].Version != "checkout-1" || c.Events[0].Source != SourceCheckout {
				t.Fatalf("a data é a do pedido: %+v", c)
			}
		case "6299990001":
			if len(c.Events) != 2 || c.last().Version != "checkout-2" {
				t.Fatalf("o texto novo continua valendo: %+v", c)
			}
		}
	}
	once, _ := os.ReadFile(path)
	again, err := s.Import(list, true)
	if twice, _ := os.ReadFile(path); err != nil || string(twice) != string(once) || again.Added != 0 || again.Before != 3 || again.After != 3 {
		t.Fatalf("rodar de novo não muda nada: %+v %v", again, err)
	}
	// Saiu depois de incluído: não volta.
	_ = s.Leave("62999990004", SourceChat, t0.Add(time.Hour))
	if _, err := s.Import(list, true); err != nil || active(t, s, "62999990004") {
		t.Fatal("quem saiu nunca volta pela importação")
	}
}

func TestImportBrokenFileChangesNothing(t *testing.T) {
	path := filepath.Join(t.TempDir(), "c.json")
	_ = os.WriteFile(path, []byte("{"), 0o600)
	if _, err := NewStore(path).Import([]Old{{"62999990001", "checkout-1", 1, t0}}, true); err == nil {
		t.Fatal("arquivo quebrado é erro")
	}
	if b, _ := os.ReadFile(path); string(b) != "{" {
		t.Fatal("não grava por cima")
	}
}
