package orders

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
)

func TestCleanRecipient(t *testing.T) {
	cases := []struct {
		in, want string
		ok       bool
	}{
		{"", "", true},
		{"   ", "", true},
		{"  Maria \n\t da   Silva\u0007 ", "Maria da Silva", true},
		{"João​ Pedro", "João Pedro", true},
		{strings.Repeat("á", MaxRecipientLen), strings.Repeat("á", MaxRecipientLen), true},
		{strings.Repeat("á", MaxRecipientLen+1), strings.Repeat("á", MaxRecipientLen+1), false},
	}
	for _, c := range cases {
		got, ok := CleanRecipient(c.in)
		if got != c.want || ok != c.ok {
			t.Errorf("CleanRecipient(%q) = %q, %v; want %q, %v", c.in, got, ok, c.want, c.ok)
		}
	}
}

// Pedido gravado antes do campo existir abre sem erro e com quem recebe vazio;
// pedido novo sem nome não grava a chave; com nome, o nome volta igual.
func TestRecipientOldEmptyAndFilled(t *testing.T) {
	s := testStore(t)
	old := `[{"id":"antigo","number":7,"status":"paid","lines":[],"buyer":{"name":"Ana Souza"},` +
		`"address":{"cep":"04538132","street":"Av. Faria Lima","number":"1000","district":"Itaim","city":"São Paulo","state":"SP"},` +
		`"shipping":{"serviceID":17},"totals":{},"mp":{},"createdAt":"2026-12-01T10:00:00Z","updatedAt":"2026-12-01T10:00:00Z","expiresAt":"2026-12-01T11:00:00Z"}]`
	if err := os.WriteFile(s.path, []byte(old), 0o644); err != nil {
		t.Fatal(err)
	}
	got, err := s.Get("antigo")
	if err != nil {
		t.Fatalf("pedido antigo não abriu: %v", err)
	}
	if got.Address.Recipient != "" || got.Address.City != "São Paulo" {
		t.Fatalf("pedido antigo = %+v", got.Address)
	}

	for _, name := range []string{"", "Maria da Silva"} {
		o, err := s.Create(func(map[string]int, []Order) (Order, error) {
			return Order{Address: Address{CEP: "04538132", Street: "Rua A", Number: "1", City: "São Paulo", State: "SP", Recipient: name}}, nil
		})
		if err != nil {
			t.Fatal(err)
		}
		back, err := s.Get(o.ID)
		if err != nil {
			t.Fatal(err)
		}
		if back.Address.Recipient != name {
			t.Fatalf("recipient = %q want %q", back.Address.Recipient, name)
		}
	}
	raw, err := os.ReadFile(s.path)
	if err != nil {
		t.Fatal(err)
	}
	if !json.Valid(raw) {
		t.Fatalf("arquivo inválido: %s", raw)
	}
	if n := strings.Count(string(raw), `"recipient"`); n != 1 {
		t.Fatalf("a chave recipient deve aparecer só no pedido preenchido, apareceu %d vezes", n)
	}
}
