package main

import (
	"io"
	"net/http"
	"strings"
	"testing"
)

func TestRegistrarSaida(t *testing.T) {
	for _, mode := range []string{modeDraft, modeTest, modeLive} {
		var path, body, auth string
		f := newFixtureWith(t, mode, testToken, func(w http.ResponseWriter, r *http.Request) {
			raw, _ := io.ReadAll(r.Body)
			path, body, auth = r.URL.Path, string(raw), r.Header.Get("Authorization")
			_, _ = io.WriteString(w, `{"ok":true}`)
		})
		out, errText := callWith[leaveInput, okOutput](t, f, "registrar_saida", leaveInput{Telefone: "62 98888-7777"})
		if errText != "" || !out.OK || path != "/api/postsale/agent/consents/leave" || auth != "Bearer "+testToken || !strings.Contains(body, "98888") {
			t.Fatalf("%s: %+v %q %s", mode, out, errText, path)
		}
	}
	f := newFixtureWith(t, modeLive, testToken, func(w http.ResponseWriter, r *http.Request) { http.NotFound(w, r) })
	if _, errText := callWith[leaveInput, okOutput](t, f, "registrar_saida", leaveInput{Telefone: "62 98888-7777"}); errText == "" {
		t.Fatal("servidor sem a rota tem de dar erro, não fingir que gravou")
	}
}
