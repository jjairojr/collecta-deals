package api

import (
	"strings"
	"testing"

	"opdeals/internal/whatsapp"
)

// Lote 220 (G702): dado de cliente não entra no log nem na nota do pedido. clientText é
// o texto que os serviços de fora devolvem nestes testes, com uma cliente inventada.
const (
	clientPhone = "5562988887777"
	clientText  = "Beatriz Fictícia, " + clientPhone + ", bia.ficticia@example.com, CPF 52998224725, Rua das Acácias Falsas 4321"
)

func noClientData(t *testing.T, where, text string) {
	t.Helper()
	for _, part := range []string{"Beatriz", "Fict", "988887777", "bia.", "example.com", "52998224725", "Acácias", "Ac%C3", "4321"} {
		if strings.Contains(text, part) {
			t.Errorf("%s tem dado da cliente (%q): %s", where, part, text)
		}
	}
}

func TestLote220PhoneOutsidePostSaleStaysOutOfTheLog(t *testing.T) {
	f := postSaleServer(t)
	out := captureStdout(t, func() {
		f.s.receive(whatsapp.Inbound{ID: "wamid.1", From: clientPhone, Name: "Beatriz Fictícia", Text: clientText, At: f.now})
	})
	noClientData(t, "log", out)
	if out != "[POSVENDA] mensagem fora do pós-venda, ignorada\n" {
		t.Fatalf("log = %q", out)
	}
}
