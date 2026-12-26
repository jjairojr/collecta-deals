package postsale

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"opdeals/internal/orders"
)

// D-COB 3, item 2: Claude.Pitch, a frase de oferta que abre a conversa de
// pós-venda (só no transporte "cloud"). Ela vai para o cliente, então: a IA só
// pode escolher um item da lista de candidatos, e qualquer resposta fora disso
// vira erro (a loja usa a frase pronta). Dados inventados.

func dcobPitchInput() PitchInput {
	return PitchInput{
		FirstName: "Cliente",
		Bought:    []orders.Line{{SKU: "inv-comprou", Name: "Carta Inventada A", Qty: 1, UnitBRL: 100}},
		Candidates: []Candidate{
			{Item: Item{SKU: "inv-1", Name: "Carta Inventada 1", UnitBRL: 20, Available: 1}},
			{Item: Item{SKU: "inv-2", Name: "Carta Inventada 2", UnitBRL: 30, Available: 2}},
		},
	}
}

func dcobPitchJSON(sku, pitch string) string {
	b, _ := json.Marshal(map[string]string{"sku": sku, "pitch": pitch})
	return string(b)
}

func TestDCOBPitchWithoutCandidatesAsksNothing(t *testing.T) {
	fake, c := newDCOBFakeClaude(t, dcobMessage("end_turn", dcobText(dcobPitchJSON("inv-1", "x"))))
	in := dcobPitchInput()
	in.Candidates = nil
	sku, pitch, err := c.Pitch(context.Background(), in)
	if err == nil || sku != "" || pitch != "" {
		t.Fatalf("sem candidatos: sku=%q pitch=%q err=%v, queria erro e nada", sku, pitch, err)
	}
	if n := len(fake.calls()); n != 0 {
		t.Fatalf("sem candidatos não pode chamar a IA: %d chamadas", n)
	}
}

func TestDCOBPitchOnlyOffersACandidate(t *testing.T) {
	fake, c := newDCOBFakeClaude(t, dcobMessage("end_turn",
		dcobText(dcobPitchJSON("inv-2", "  Leva a Carta Inventada 2\npor R$ 30,00,\tcombina com a sua!  "))))
	sku, pitch, err := c.Pitch(context.Background(), dcobPitchInput())
	if err != nil {
		t.Fatal(err)
	}
	if sku != "inv-2" {
		t.Fatalf("sku = %q, queria inv-2", sku)
	}
	if want := "Leva a Carta Inventada 2 por R$ 30,00, combina com a sua!"; pitch != want {
		t.Fatalf("frase = %q, queria %q (sem quebra de linha, espaço único)", pitch, want)
	}
	calls := fake.calls()
	if len(calls) != 1 {
		t.Fatalf("chamadas = %d, queria 1", len(calls))
	}
	// A IA só pode responder um SKU da lista: o esquema leva os candidatos como enum.
	enum, _ := dcobDig(calls[0], "output_config", "format", "schema", "properties", "sku", "enum").([]any)
	if len(enum) != 2 || enum[0] != "inv-1" || enum[1] != "inv-2" {
		t.Fatalf("enum do sku = %v, queria [inv-1 inv-2]", enum)
	}
	// Os dados que a IA lê trazem os candidatos e o que o cliente comprou.
	user, _ := dcobDig(calls[0], "messages", 0, "content", 0, "text").(string)
	for _, want := range []string{`"cliente":"Cliente"`, "inv-1", "inv-2", "Carta Inventada A"} {
		if !strings.Contains(user, want) {
			t.Fatalf("dados enviados sem %q: %s", want, user)
		}
	}
}

func TestDCOBPitchLongTextIsCut(t *testing.T) {
	long := strings.Repeat("a", MaxPitchRunes+50)
	_, c := newDCOBFakeClaude(t, dcobMessage("end_turn", dcobText(dcobPitchJSON("inv-1", long))))
	_, pitch, err := c.Pitch(context.Background(), dcobPitchInput())
	if err != nil {
		t.Fatal(err)
	}
	if n := len([]rune(pitch)); n != MaxPitchRunes {
		t.Fatalf("frase com %d letras, queria o corte em MaxPitchRunes (%d)", n, MaxPitchRunes)
	}
}

func TestDCOBPitchBadAnswersAreErrors(t *testing.T) {
	cases := []struct {
		name  string
		reply map[string]any
	}{
		{"sku fora da lista", dcobMessage("end_turn", dcobText(dcobPitchJSON("inv-esgotado", "Leva a carta que não está na lista")))},
		{"sku vazio", dcobMessage("end_turn", dcobText(dcobPitchJSON("", "Leva uma carta")))},
		{"recusa", dcobMessage("refusal", dcobText(dcobPitchJSON("inv-1", "Leva a Carta Inventada 1")))},
		{"texto que não é JSON", dcobMessage("end_turn", dcobText("Leva a Carta Inventada 1!"))},
		{"resposta sem texto", dcobMessage("end_turn")},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, c := newDCOBFakeClaude(t, tc.reply)
			sku, pitch, err := c.Pitch(context.Background(), dcobPitchInput())
			if err == nil || sku != "" || pitch != "" {
				t.Fatalf("sku=%q pitch=%q err=%v, queria erro e nada para o cliente", sku, pitch, err)
			}
		})
	}
}

func TestDCOBPitchServerErrorIsError(t *testing.T) {
	fake, c := newDCOBFakeClaude(t)
	fake.status = 500
	sku, pitch, err := c.Pitch(context.Background(), dcobPitchInput())
	if err == nil || sku != "" || pitch != "" {
		t.Fatalf("falha da IA: sku=%q pitch=%q err=%v, queria erro", sku, pitch, err)
	}
	if n := len(fake.calls()); n != 1 {
		t.Fatalf("chamadas = %d, queria 1 (sem repetir no teste)", n)
	}
}

func TestDCOBNewClaudeDefaultModel(t *testing.T) {
	if c := NewClaude("chave-inventada-dcob", ""); c.model != DefaultModel {
		t.Fatalf("modelo = %q, queria %q", c.model, DefaultModel)
	}
	if c := NewClaude("chave-inventada-dcob", "modelo-inventado"); c.model != "modelo-inventado" {
		t.Fatalf("modelo = %q, queria modelo-inventado", c.model)
	}
}
