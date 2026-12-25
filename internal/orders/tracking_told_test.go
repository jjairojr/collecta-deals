package orders

import (
	"os"
	"strings"
	"testing"
	"time"
)

// Lote 238 (G751): o arquivo de pedidos de antes do campo trackingToldByHand abre igual, e o
// campo só aparece no pedido que a loja marcou.
func TestTrackingToldOldFileAndDefault(t *testing.T) {
	s := testStore(t)
	old := `[{"id":"antigo","number":7,"status":"shipped","lines":[],"buyer":{"name":"Ana Souza","cpf":"1"},` +
		`"address":{},"shipping":{},"totals":{},"mp":{},"trackingCode":"AB123456789BR",` +
		`"trackingFailure":{"code":"AB123456789BR","reason":"telefone_incompleto"},` +
		`"createdAt":"2026-12-01T10:00:00Z","updatedAt":"2026-12-01T10:00:00Z","expiresAt":"2026-12-01T12:00:00Z"}]`
	if err := os.WriteFile(s.path, []byte(old), 0o644); err != nil {
		t.Fatal(err)
	}
	got, err := s.Get("antigo")
	if err != nil {
		t.Fatalf("pedido antigo não abriu: %v", err)
	}
	if got.TrackingToldByHand != nil || got.Status != StatusShipped || got.TrackingCode != "AB123456789BR" ||
		got.TrackingFailure == nil || got.TrackingFailure.Reason != TrackingShortPhone {
		t.Fatalf("pedido antigo = %+v", got)
	}

	// Gravar o pedido sem a marca não escreve o campo.
	if _, err := s.Update("antigo", func(o *Order) { o.Notes = "conferido" }); err != nil {
		t.Fatal(err)
	}
	body, err := os.ReadFile(s.path)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(body), "trackingToldByHand") {
		t.Fatalf("pedido sem a marca gravou trackingToldByHand: %s", body)
	}

	// Com a marca, o código e a hora voltam iguais.
	at := time.Date(2026, 12, 20, 15, 4, 5, 0, time.UTC)
	if _, err := s.Update("antigo", func(o *Order) { o.TrackingToldByHand = &TrackingTold{Code: o.TrackingCode, At: at} }); err != nil {
		t.Fatal(err)
	}
	got, err = s.Get("antigo")
	if err != nil {
		t.Fatal(err)
	}
	if told := got.TrackingToldByHand; told == nil || told.Code != "AB123456789BR" || !told.At.Equal(at) {
		t.Fatalf("marca gravada = %+v", got.TrackingToldByHand)
	}
	if got.TrackingFailure == nil || got.TrackingNotified != "" {
		t.Fatalf("a marca mexeu no aviso automático: %+v", got)
	}
}
