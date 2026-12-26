package trades

import (
	"encoding/json"
	"os"
	"reflect"
	"testing"
	"time"
)

// G1234: a lista sai do cache enquanto o arquivo não muda, e quem recebe pode mexer
// nela sem estragar a próxima leitura.
func TestListCacheReturnsCopyG1234(t *testing.T) {
	s := newTestStore(t)
	a, err := s.Add(Trade{Number: "OP16-080", Name: "Teach", Set: "OP16", Qty: 1, Photos: []string{"a.jpg"}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Update(a.ID, func(t *Trade) { t.FormerSlugs = []string{"velho"} }); err != nil {
		t.Fatal(err)
	}
	first, err := s.List()
	if err != nil {
		t.Fatal(err)
	}
	first[0].Name = "mexido"
	first[0].Photos[0] = "mexido.jpg"
	first[0].FormerSlugs[0] = "mexido"
	_ = append(first[0].Photos, "extra.jpg")

	again, err := s.List()
	if err != nil {
		t.Fatal(err)
	}
	if again[0].Name != "Teach" || again[0].Photos[0] != "a.jpg" || len(again[0].Photos) != 1 || again[0].FormerSlugs[0] != "velho" {
		t.Fatalf("o cache mudou com a cópia de quem leu: %+v", again[0])
	}
}

// G1234: cada gravação daqui aparece na leitura seguinte.
func TestListCacheDropsOnWriteG1234(t *testing.T) {
	s := newTestStore(t)
	a, err := s.Add(Trade{Number: "OP16-080", Name: "Teach", Set: "OP16", Qty: 1, AskBRL: 100})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.List(); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Update(a.ID, func(t *Trade) { t.AskBRL = 120 }); err != nil {
		t.Fatal(err)
	}
	all, err := s.List()
	if err != nil {
		t.Fatal(err)
	}
	if len(all) != 1 || all[0].AskBRL != 120 {
		t.Fatalf("depois de gravar 120, a lista mostra %+v", all)
	}
	if _, err := s.Add(Trade{Number: "OP16-081", Name: "Luffy", Set: "OP16", Qty: 1}); err != nil {
		t.Fatal(err)
	}
	if all, _ := s.List(); len(all) != 2 {
		t.Fatalf("depois do segundo item, a lista tem %d", len(all))
	}
}

// G1234: um arquivo trocado por fora (script, cópia de volume) é lido de novo, mesmo
// com o mesmo tamanho, porque a data muda.
func TestListCacheSeesOutsideWriteG1234(t *testing.T) {
	s := newTestStore(t)
	if _, err := s.Add(Trade{Number: "OP16-080", Name: "Teach", Set: "OP16", Qty: 1, AskBRL: 12.5}); err != nil {
		t.Fatal(err)
	}
	all, err := s.List()
	if err != nil {
		t.Fatal(err)
	}
	all[0].AskBRL = 13.5 // mesmo tamanho no JSON
	body, _ := json.MarshalIndent(all, "", "  ")
	if err := os.WriteFile(s.path, body, 0o644); err != nil {
		t.Fatal(err)
	}
	later := time.Now().Add(2 * time.Second)
	if err := os.Chtimes(s.path, later, later); err != nil {
		t.Fatal(err)
	}
	again, err := s.List()
	if err != nil {
		t.Fatal(err)
	}
	if again[0].AskBRL != 13.5 {
		t.Fatalf("a troca por fora não apareceu: %v", again[0].AskBRL)
	}
	if err := os.Remove(s.path); err != nil {
		t.Fatal(err)
	}
	if gone, err := s.List(); err != nil || len(gone) != 0 {
		t.Fatalf("arquivo apagado deve dar lista vazia, veio %d (%v)", len(gone), err)
	}
}

// G1234: cloneTrades copia só Photos e FormerSlugs. Um campo novo de lista, mapa ou
// ponteiro em Trade precisa entrar lá, senão quem lê mexe no cache.
func TestTradeReferenceFieldsG1234(t *testing.T) {
	known := map[string]bool{"Photos": true, "FormerSlugs": true}
	typ := reflect.TypeOf(Trade{})
	for i := 0; i < typ.NumField(); i++ {
		f := typ.Field(i)
		switch f.Type.Kind() {
		case reflect.Slice, reflect.Map, reflect.Pointer, reflect.Interface:
			if !known[f.Name] {
				t.Errorf("Trade.%s é referência: copie em cloneTrades e ponha aqui", f.Name)
			}
		}
	}
}
