package quotes

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"testing"
	"time"
)

// Orçamento gravado por uma versão antiga do painel: sem mercado, sem câmbio, sem % por
// item. Dados de exemplo.
const oldFile = `[
  {
    "id": "a1",
    "name": "Pasta do João",
    "pct": 55,
    "items": [
      {"number": "OP01-001", "name": "Roronoa Zoro", "set": "Romance Dawn", "qty": 2, "unitBRL": 12.5}
    ],
    "notes": "levar na sexta",
    "createdAt": "2026-03-01T10:00:00Z",
    "updatedAt": "2026-03-02T10:00:00Z"
  },
  {
    "id": "b2",
    "name": "Coleção da Ana",
    "pct": 60,
    "market": "liga",
    "fxRate": 5.4,
    "items": [],
    "createdAt": "2026-04-01T10:00:00Z",
    "updatedAt": "2026-04-05T10:00:00Z"
  }
]`

func storeWith(t *testing.T, body string) (*Store, string) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "dados", "quotes.json")
	if body != "" {
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return NewStore(path, nil), path
}

func readFile(t *testing.T, path string) []Quote {
	t.Helper()
	body, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var out []Quote
	if err := json.Unmarshal(body, &out); err != nil {
		t.Fatalf("arquivo gravado não é JSON válido: %v", err)
	}
	return out
}

func byID(all []Quote, id string) (Quote, bool) {
	for _, q := range all {
		if q.ID == id {
			return q, true
		}
	}
	return Quote{}, false
}

func TestListReadsOldFileAsIs(t *testing.T) {
	s, _ := storeWith(t, oldFile)
	all, err := s.List()
	if err != nil {
		t.Fatal(err)
	}
	if len(all) != 2 || all[0].ID != "b2" || all[1].ID != "a1" {
		t.Fatalf("lista = %+v, quer b2 (mais novo) e depois a1", all)
	}
	a := all[1]
	if a.Market != "" || a.FXRate != 0 || a.Pct != 55 || a.Notes != "levar na sexta" {
		t.Errorf("ler não pode mudar o orçamento antigo: %+v", a)
	}
	want := Item{Number: "OP01-001", Name: "Roronoa Zoro", Set: "Romance Dawn", Qty: 2, UnitBRL: 12.5}
	if len(a.Items) != 1 || a.Items[0] != want {
		t.Errorf("itens = %+v, quer %+v", a.Items, want)
	}
}

func TestMissingFileIsEmptyAndFirstAddCreatesIt(t *testing.T) {
	s, path := storeWith(t, "")
	all, err := s.List()
	if err != nil || len(all) != 0 {
		t.Fatalf("sem arquivo: lista %v, erro %v; quer vazia, sem erro", all, err)
	}
	q, err := s.Add(Quote{Name: "Primeiro", Items: []Item{{Number: "OP01-002", Qty: 1, UnitBRL: 3}}})
	if err != nil {
		t.Fatal(err)
	}
	if got := readFile(t, path); len(got) != 1 || got[0].ID != q.ID {
		t.Fatalf("arquivo = %+v, quer só o orçamento novo", got)
	}
	if _, err := os.Stat(path + ".tmp"); !os.IsNotExist(err) {
		t.Errorf("sobrou o arquivo temporário: %v", err)
	}
}

func TestAddKeepsOldQuotesAndFillsDefaults(t *testing.T) {
	s, path := storeWith(t, oldFile)
	before := readFile(t, path)
	q, err := s.Add(Quote{Items: []Item{{Number: "OP02-010", Qty: 0, Pct: -5, UnitBRL: 7}}})
	if err != nil {
		t.Fatal(err)
	}
	if q.ID == "" || q.CreatedAt.IsZero() || !q.CreatedAt.Equal(q.UpdatedAt) {
		t.Errorf("novo orçamento sem id ou datas: %+v", q)
	}
	if q.Name != q.CreatedAt.Format("02/01/2006") || q.Pct != 60 || q.Market != "tcg" {
		t.Errorf("padrões = nome %q, pct %v, mercado %q", q.Name, q.Pct, q.Market)
	}
	if q.Items[0].Qty != 1 || q.Items[0].Pct != 0 {
		t.Errorf("item = %+v, quer qty 1 e pct 0 (regra atual)", q.Items[0])
	}
	after := readFile(t, path)
	if len(after) != 3 {
		t.Fatalf("arquivo com %d orçamentos, quer 3", len(after))
	}
	if !reflect.DeepEqual(after[:2], before) {
		t.Errorf("gravar um novo mudou os antigos:\nantes  %+v\ndepois %+v", before, after[:2])
	}
	if saved, ok := byID(after, q.ID); !ok || !reflect.DeepEqual(saved.Items, q.Items) {
		t.Errorf("o gravado = %+v, quer %+v", saved, q)
	}
}

func TestUpdateKeepsIDAndCreatedAt(t *testing.T) {
	s, path := storeWith(t, oldFile)
	start := time.Now()
	q, err := s.Update("a1", Quote{ID: "outro", Name: "Pasta do João", Pct: 50, Market: "liga", Items: []Item{{Number: "OP01-001", Qty: 3, UnitBRL: 12.5}}})
	if err != nil {
		t.Fatal(err)
	}
	created := time.Date(2026, 3, 1, 10, 0, 0, 0, time.UTC)
	if q.ID != "a1" || !q.CreatedAt.Equal(created) || q.UpdatedAt.Before(start) {
		t.Errorf("id %q, criado %v, mudado %v", q.ID, q.CreatedAt, q.UpdatedAt)
	}
	after := readFile(t, path)
	saved, _ := byID(after, "a1")
	if saved.Pct != 50 || saved.Market != "liga" || saved.Items[0].Qty != 3 || saved.Notes != "" {
		t.Errorf("gravado = %+v", saved)
	}
	other, _ := byID(after, "b2")
	if !reflect.DeepEqual(other, readFileOf(t, oldFile)[1]) {
		t.Errorf("mudar um orçamento mexeu em outro: %+v", other)
	}
	if _, err := s.Update("nao-existe", Quote{}); !errors.Is(err, ErrNotFound) {
		t.Errorf("mudar um que não existe: erro %v, quer ErrNotFound", err)
	}
}

func TestDeleteRemovesOnlyThatQuote(t *testing.T) {
	s, path := storeWith(t, oldFile)
	if err := s.Delete("a1"); err != nil {
		t.Fatal(err)
	}
	after := readFile(t, path)
	if len(after) != 1 || !reflect.DeepEqual(after[0], readFileOf(t, oldFile)[1]) {
		t.Fatalf("depois de excluir a1: %+v", after)
	}
	body, _ := os.ReadFile(path)
	if err := s.Delete("a1"); !errors.Is(err, ErrNotFound) {
		t.Errorf("excluir de novo: erro %v, quer ErrNotFound", err)
	}
	if again, _ := os.ReadFile(path); string(again) != string(body) {
		t.Error("excluir um que não existe regravou o arquivo")
	}
	if err := s.Delete("b2"); err != nil {
		t.Fatal(err)
	}
	if got := readFile(t, path); len(got) != 0 {
		t.Errorf("excluir o último: %+v, quer lista vazia", got)
	}
}

func TestBrokenFileIsNeverOverwritten(t *testing.T) {
	broken := oldFile[:len(oldFile)/2]
	s, path := storeWith(t, broken)
	if _, err := s.List(); err == nil {
		t.Error("ler arquivo quebrado: quer erro")
	}
	if _, err := s.Add(Quote{Name: "novo"}); err == nil {
		t.Error("gravar com arquivo quebrado: quer erro")
	}
	if _, err := s.Update("a1", Quote{Name: "x"}); err == nil || errors.Is(err, ErrNotFound) {
		t.Errorf("mudar com arquivo quebrado: erro %v, quer erro de leitura", err)
	}
	if err := s.Delete("a1"); err == nil || errors.Is(err, ErrNotFound) {
		t.Errorf("excluir com arquivo quebrado: erro %v, quer erro de leitura", err)
	}
	body, err := os.ReadFile(path)
	if err != nil || string(body) != broken {
		t.Fatalf("o arquivo quebrado foi trocado (%v): os orçamentos se perderiam", err)
	}
	if _, err := os.Stat(path + ".tmp"); !os.IsNotExist(err) {
		t.Errorf("sobrou o arquivo temporário: %v", err)
	}
}

func readFileOf(t *testing.T, body string) []Quote {
	t.Helper()
	var out []Quote
	if err := json.Unmarshal([]byte(body), &out); err != nil {
		t.Fatal(err)
	}
	return out
}
