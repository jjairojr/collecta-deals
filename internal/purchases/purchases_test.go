package purchases

import (
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"opdeals/internal/logx"
)

func newTestStore(t *testing.T) (*Store, string) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "sub", "purchases.json")
	return NewStore(path, logx.New(io.Discard)), path
}

func writeFile(t *testing.T, path, body string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
}

func mustAdd(t *testing.T, s *Store, p Purchase) Purchase {
	t.Helper()
	out, err := s.Add(p)
	if err != nil {
		t.Fatal(err)
	}
	return out
}

func mustList(t *testing.T, s *Store) []Purchase {
	t.Helper()
	all, err := s.List()
	if err != nil {
		t.Fatal(err)
	}
	return all
}

func TestMissingFileIsEmpty(t *testing.T) {
	s, path := newTestStore(t)
	all := mustList(t, s)
	if all == nil || len(all) != 0 {
		t.Fatalf("queria lista vazia, veio %#v", all)
	}
	if _, err := s.Update("x", Purchase{}); !errors.Is(err, ErrNotFound) {
		t.Fatalf("update: %v", err)
	}
	if err := s.Delete("x"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("delete: %v", err)
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatalf("leitura e erro não podem criar o arquivo: %v", err)
	}
}

func TestAddSurvivesReopen(t *testing.T) {
	s, path := newTestStore(t)
	in := Purchase{ID: "escolhido-fora", Date: "2026-12-01", Store: "Loja Exemplo", ShippingBRL: 25.9, Notes: "caixa"}
	got := mustAdd(t, s, in)
	if got.ID == "" || got.ID == in.ID {
		t.Fatalf("o id é do servidor, veio %q", got.ID)
	}
	if got.CreatedAt.IsZero() || !got.UpdatedAt.Equal(got.CreatedAt) {
		t.Fatalf("datas de criação: %v e %v", got.CreatedAt, got.UpdatedAt)
	}
	all := mustList(t, NewStore(path, logx.New(io.Discard)))
	if len(all) != 1 {
		t.Fatalf("queria 1 compra, veio %d", len(all))
	}
	p := all[0]
	if p.ID != got.ID || p.Date != in.Date || p.Store != in.Store || p.ShippingBRL != in.ShippingBRL || p.Notes != in.Notes {
		t.Fatalf("gravou diferente: %+v", p)
	}
	if _, err := os.Stat(path + ".tmp"); !os.IsNotExist(err) {
		t.Fatalf("sobrou arquivo temporário: %v", err)
	}
}

func TestAddWithoutDateUsesToday(t *testing.T) {
	s, _ := newTestStore(t)
	before := time.Now().Format("2006-01-02")
	got := mustAdd(t, s, Purchase{Store: "Loja Exemplo"})
	after := time.Now().Format("2006-01-02")
	if got.Date != before && got.Date != after {
		t.Fatalf("data %q, queria hoje", got.Date)
	}
}

func TestUpdate(t *testing.T) {
	s, _ := newTestStore(t)
	other := mustAdd(t, s, Purchase{Date: "2026-11-01", Store: "Outra", ShippingBRL: 10})
	p := mustAdd(t, s, Purchase{Date: "2026-12-01", Store: "Antes", ShippingBRL: 5, Notes: "nota"})

	got, err := s.Update(p.ID, Purchase{ID: "outro-id", Store: "Depois", ShippingBRL: 0, CreatedAt: time.Unix(0, 0)})
	if err != nil {
		t.Fatal(err)
	}
	if got.ID != p.ID || !got.CreatedAt.Equal(p.CreatedAt) {
		t.Fatalf("id ou criação mudou: %+v", got)
	}
	if got.Date != p.Date {
		t.Fatalf("sem data no pedido, a antiga fica: %q", got.Date)
	}
	if got.UpdatedAt.Before(p.UpdatedAt) {
		t.Fatalf("UpdatedAt voltou: %v", got.UpdatedAt)
	}
	all := mustList(t, s)
	if len(all) != 2 || all[0].Store != "Depois" || all[0].ShippingBRL != 0 || all[0].Notes != "" {
		t.Fatalf("depois de mudar: %+v", all)
	}
	if all[1].ID != other.ID || all[1].Store != "Outra" || all[1].ShippingBRL != 10 {
		t.Fatalf("mexeu na compra do lado: %+v", all[1])
	}
	if _, err := s.Update("nao-existe", Purchase{Store: "X"}); !errors.Is(err, ErrNotFound) {
		t.Fatalf("id desconhecido: %v", err)
	}
	if n := len(mustList(t, s)); n != 2 {
		t.Fatalf("id desconhecido criou compra: %d", n)
	}
}

func TestDelete(t *testing.T) {
	s, _ := newTestStore(t)
	a := mustAdd(t, s, Purchase{Date: "2026-12-01"})
	b := mustAdd(t, s, Purchase{Date: "2026-12-02"})
	c := mustAdd(t, s, Purchase{Date: "2026-12-03"})
	if err := s.Delete(b.ID); err != nil {
		t.Fatal(err)
	}
	if err := s.Delete(b.ID); !errors.Is(err, ErrNotFound) {
		t.Fatalf("apagar de novo: %v", err)
	}
	all := mustList(t, s)
	if len(all) != 2 || all[0].ID != c.ID || all[1].ID != a.ID {
		t.Fatalf("sobrou errado: %+v", all)
	}
	for _, id := range []string{a.ID, c.ID} {
		if err := s.Delete(id); err != nil {
			t.Fatal(err)
		}
	}
	if n := len(mustList(t, s)); n != 0 {
		t.Fatalf("queria vazio, veio %d", n)
	}
}

func TestListOrder(t *testing.T) {
	s, path := newTestStore(t)
	writeFile(t, path, `[
  {"id":"sem-data","date":"","createdAt":"2026-12-09T10:00:00Z","updatedAt":"2026-12-09T10:00:00Z"},
  {"id":"velha","date":"2026-11-01","createdAt":"2026-12-08T10:00:00Z","updatedAt":"2026-12-08T10:00:00Z"},
  {"id":"nova-cedo","date":"2026-12-01","createdAt":"2026-12-01T10:00:00Z","updatedAt":"2026-12-01T10:00:00Z"},
  {"id":"nova-tarde","date":"2026-12-01","createdAt":"2026-12-01T11:00:00Z","updatedAt":"2026-12-01T11:00:00Z"}
]`)
	var got []string
	for _, p := range mustList(t, s) {
		got = append(got, p.ID)
	}
	if want := "[nova-tarde nova-cedo velha sem-data]"; fmt.Sprint(got) != want {
		t.Fatalf("ordem %v, queria %s", got, want)
	}
}

// Arquivo de antes dos campos opcionais, e com um campo que esta versão não conhece.
func TestOldFile(t *testing.T) {
	s, path := newTestStore(t)
	writeFile(t, path, `[{"id":"antiga","date":"2025-01-05","createdAt":"2025-01-05T12:00:00Z","updatedAt":"2025-01-05T12:00:00Z","campoDesconhecido":7}]`)
	all := mustList(t, s)
	if len(all) != 1 || all[0].ID != "antiga" || all[0].Date != "2025-01-05" || all[0].ShippingBRL != 0 || all[0].Store != "" {
		t.Fatalf("arquivo antigo: %+v", all)
	}
	nova := mustAdd(t, s, Purchase{Date: "2026-12-01"})
	all = mustList(t, s)
	if len(all) != 2 || all[0].ID != nova.ID || all[1].ID != "antiga" {
		t.Fatalf("depois de gravar por cima do antigo: %+v", all)
	}
	if want := time.Date(2025, 1, 5, 12, 0, 0, 0, time.UTC); !all[1].CreatedAt.Equal(want) {
		t.Fatalf("criação da antiga mudou: %v", all[1].CreatedAt)
	}
}

// O arquivo estragado é a única cópia do que foi pago: nenhuma gravação pode passar por cima.
func TestCorruptFileIsNeverOverwritten(t *testing.T) {
	for name, body := range map[string]string{
		"cortado":     `[{"id":"a","date":"2026-12-01","shippingBRL":12`,
		"vazio":       "",
		"outro tipo":  `{"id":"a"}`,
		"campo ruim":  `[{"id":"a","shippingBRL":"doze"}]`,
		"lixo no fim": `[{"id":"a"}]]`,
	} {
		t.Run(name, func(t *testing.T) {
			s, path := newTestStore(t)
			writeFile(t, path, body)
			if _, err := s.List(); err == nil {
				t.Error("List leu sem erro")
			}
			if _, err := s.Add(Purchase{Store: "Nova"}); err == nil {
				t.Error("Add gravou")
			}
			if _, err := s.Update("a", Purchase{Store: "Nova"}); err == nil || errors.Is(err, ErrNotFound) {
				t.Errorf("Update: %v", err)
			}
			if err := s.Delete("a"); err == nil || errors.Is(err, ErrNotFound) {
				t.Errorf("Delete: %v", err)
			}
			after, err := os.ReadFile(path)
			if err != nil {
				t.Fatal(err)
			}
			if string(after) != body {
				t.Fatalf("o arquivo mudou: %q", after)
			}
		})
	}
}

// Falha no meio da gravação: o que já estava no arquivo fica.
func TestFailedWriteKeepsOldFile(t *testing.T) {
	s, path := newTestStore(t)
	p := mustAdd(t, s, Purchase{Date: "2026-12-01", Store: "Fica"})
	before, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(path+".tmp", 0o755); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Add(Purchase{Store: "Não entra"}); err == nil {
		t.Error("Add sem gravar não avisou")
	}
	if _, err := s.Update(p.ID, Purchase{Store: "Não muda"}); err == nil {
		t.Error("Update sem gravar não avisou")
	}
	if err := s.Delete(p.ID); err == nil {
		t.Error("Delete sem gravar não avisou")
	}
	after, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if string(after) != string(before) {
		t.Fatalf("o arquivo mudou: %s", after)
	}
}

func TestConcurrentWrites(t *testing.T) {
	s, _ := newTestStore(t)
	gone := mustAdd(t, s, Purchase{Date: "2026-01-01", Store: "apagar"})
	kept := mustAdd(t, s, Purchase{Date: "2026-01-02", Store: "mudar"})

	const n = 25
	errs := make(chan error, 2*n+2)
	var wg sync.WaitGroup
	run := func(f func() error) {
		wg.Add(1)
		go func() {
			defer wg.Done()
			errs <- f()
		}()
	}
	for i := range n {
		run(func() error {
			_, err := s.Add(Purchase{Date: "2026-12-01", Store: fmt.Sprintf("loja %d", i)})
			return err
		})
		run(func() error { _, err := s.List(); return err })
	}
	run(func() error { return s.Delete(gone.ID) })
	run(func() error { _, err := s.Update(kept.ID, Purchase{Store: "mudada"}); return err })
	wg.Wait()
	close(errs)
	for err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}

	ids, stores := map[string]bool{}, map[string]bool{}
	for _, p := range mustList(t, s) {
		ids[p.ID], stores[p.Store] = true, true
	}
	if len(ids) != n+1 || len(stores) != n+1 {
		t.Fatalf("queria %d compras diferentes, veio %d ids e %d lojas", n+1, len(ids), len(stores))
	}
	if ids[gone.ID] || !ids[kept.ID] || !stores["mudada"] || stores["mudar"] {
		t.Fatalf("apagar ou mudar se perdeu: %v", stores)
	}
}
