package main

import (
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"opdeals/internal/whatsapp"
)

type fakeRecovery struct {
	mu   sync.Mutex
	off  bool
	html bool
	sent []string
	auth []string

	reminder string // JSON de um item de lembrete, ou vazio
	check    string // resposta da conferência
	checked  []string
}

const recoveryMsg = "Oi, Ana! Aqui é da Collecta. Vi que o pagamento do pedido #77 não foi concluído. Se ainda quiser, os itens estão aqui: https://www.collectatcg.com.br/pedido/o77. Qualquer dúvida, me chama por aqui."

func (f *fakeRecovery) handler(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	f.auth = append(f.auth, r.Header.Get("Authorization"))
	f.mu.Unlock()
	if f.off {
		http.NotFound(w, r)
		return
	}
	if f.html {
		_, _ = io.WriteString(w, "<!doctype html><html><body>Collecta</body></html>")
		return
	}
	switch {
	case r.Method == http.MethodGet && r.URL.Path == "/api/postsale/agent/recovery/orders":
		_, _ = io.WriteString(w, `{"ligado":true,"pedidos":[
			{"id":"o77","numero":77,"primeiroNome":"Ana","telefone":"5562988887777","motivo":"pix_expirado","mensagem":"`+recoveryMsg+`"},
			{"id":"o78","numero":78,"primeiroNome":"Bia","telefone":"5511999998888","motivo":"pagamento_recusado","mensagem":"Oi, Bia!"}`+f.reminder+`]}`)
	case r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, "/check"):
		f.mu.Lock()
		f.checked = append(f.checked, r.URL.Path)
		f.mu.Unlock()
		if f.check == "" {
			http.Error(w, "fora do ar", http.StatusInternalServerError)
			return
		}
		_, _ = io.WriteString(w, f.check)
	case r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, "/sent"):
		f.mu.Lock()
		f.sent = append(f.sent, r.URL.Path)
		f.mu.Unlock()
		_, _ = io.WriteString(w, `{"ok":true}`)
	default:
		http.NotFound(w, r)
	}
}

func TestRecoveryOffWhenServerHasNoRoute(t *testing.T) {
	api := &fakeRecovery{off: true}
	f := newFixtureWith(t, modeLive, testToken, api.handler)
	out, errText := callWith[struct{}, recoveryListOut](t, f, "recuperar_pedidos", struct{}{})
	if errText != "" || len(out.Pedidos) != 0 || out.Regras != "" || !strings.Contains(out.Aviso, "desligada") {
		t.Fatalf("sem a rota, segue a rodada sem pedido: %+v %q", out, errText)
	}
}

func TestRecoveryOffWhenServerAnswersWithSitePage(t *testing.T) {
	api := &fakeRecovery{html: true}
	f := newFixtureWith(t, modeLive, testToken, api.handler)
	out, errText := callWith[struct{}, recoveryListOut](t, f, "recuperar_pedidos", struct{}{})
	if errText != "" || len(out.Pedidos) != 0 || !strings.Contains(out.Aviso, "desligada") {
		t.Fatalf("página do site no lugar da lista também é desligada: %+v %q", out, errText)
	}
}

func TestRecoveryListSendAndHistory(t *testing.T) {
	api := &fakeRecovery{}
	f := newFixtureWith(t, modeLive, testToken, api.handler)
	out, errText := callWith[struct{}, recoveryListOut](t, f, "recuperar_pedidos", struct{}{})
	if errText != "" || len(out.Pedidos) != 2 || out.Regras != rules[rulesRecovery] || !strings.Contains(out.Regras, "NÃO chame `autorizar_envio`") {
		t.Fatalf("lista errada: %+v %q", out, errText)
	}
	if out.Pedidos[0].Mensagem != recoveryMsg {
		t.Fatalf("a mensagem tem de vir exatamente como o servidor mandou: %q", out.Pedidos[0].Mensagem)
	}
	if _, errText := callWith[recoveryIDInput, okOutput](t, f, "recuperar_enviado", recoveryIDInput{ID: "o77"}); errText != "" {
		t.Fatal(errText)
	}
	if len(api.sent) != 1 || api.sent[0] != "/api/postsale/agent/recovery/orders/o77/sent" || api.auth[0] != "Bearer "+testToken {
		t.Fatalf("marcação errada: %+v %+v", api.sent, api.auth)
	}
	hist, _ := callTool[historyOutput](t, f, "historico_bot", map[string]string{"telefone": "5562988887777"})
	if len(hist.Mensagens) != 1 || hist.Mensagens[0].Texto != recoveryMsg {
		t.Fatalf("a mensagem enviada devia ir para o histórico: %+v", hist)
	}
	if _, errText := callWith[recoveryFailedInput, okOutput](t, f, "recuperar_falhou", recoveryFailedInput{ID: "o78", Erro: "número sem WhatsApp"}); errText != "" {
		t.Fatal(errText)
	}
	again, _ := callWith[struct{}, recoveryListOut](t, f, "recuperar_pedidos", struct{}{})
	for _, p := range again.Pedidos {
		if p.ID == "o78" {
			t.Fatal("número sem WhatsApp não volta para a lista")
		}
	}
}

func TestRecoveryDraftAndTestModes(t *testing.T) {
	api := &fakeRecovery{}
	draft := newFixtureWith(t, modeDraft, testToken, api.handler)
	out, _ := callWith[struct{}, recoveryListOut](t, draft, "recuperar_pedidos", struct{}{})
	if len(out.Pedidos) != 0 || len(api.auth) != 0 {
		t.Fatalf("modo rascunho não chama o servidor nem envia: %+v", out)
	}
	test := newFixtureWith(t, modeTest, testToken, api.handler)
	out, _ = callWith[struct{}, recoveryListOut](t, test, "recuperar_pedidos", struct{}{})
	if len(out.Pedidos) != 1 || !test.app.cfg.TestPhones[whatsapp.PhoneKey(out.Pedidos[0].Telefone)] {
		t.Fatalf("modo teste só manda para telefone de teste: %+v", out.Pedidos)
	}
}

const (
	reminderItem = `,{"id":"o79","numero":79,"primeiroNome":"Caio","telefone":"5562977776666","motivo":"pix_pendente","conferir":true,"mensagem":""}`
	reminderMsg  = "Oi, Caio! Vi que seu pedido #79 no site ainda tá esperando o Pix. Dá pra finalizar por aqui: https://www.collectatcg.com.br/pedido/o79"
)

func (f *fixture) historyOf(t *testing.T, phone string) []historyEntry {
	t.Helper()
	out, _ := callTool[historyOutput](t, f, "historico_bot", map[string]string{"telefone": phone})
	return out.Mensagens
}

func TestReminderCheckedThenSent(t *testing.T) {
	api := &fakeRecovery{reminder: reminderItem, check: `{"enviar":true,"mensagem":"` + reminderMsg + `"}`}
	f := newFixtureWith(t, modeLive, testToken, api.handler)

	early, _ := callWith[recoveryIDInput, recoveryCheckOut](t, f, "recuperar_conferir", recoveryIDInput{ID: "o79"})
	if early.Enviar || len(api.checked) != 0 {
		t.Fatalf("pedido fora da lista não é conferido: %+v %v", early, api.checked)
	}
	list, _ := callWith[struct{}, recoveryListOut](t, f, "recuperar_pedidos", struct{}{})
	if len(list.Pedidos) != 3 || !list.Pedidos[2].Conferir || list.Pedidos[2].Mensagem != "" || list.Pedidos[2].Motivo != "pix_pendente" ||
		!strings.Contains(list.Regras, "`recuperar_conferir`") {
		t.Fatalf("lista = %+v", list)
	}
	if got := f.historyOf(t, "5562977776666"); len(got) != 0 {
		t.Fatalf("só listar não registra: %+v", got)
	}
	for range 2 { // a segunda é a rodada seguinte, para confirmar a entrega
		out, errText := callWith[recoveryIDInput, recoveryCheckOut](t, f, "recuperar_conferir", recoveryIDInput{ID: "o79"})
		if errText != "" || !out.Enviar || out.Mensagem != reminderMsg {
			t.Fatalf("liberado: %+v %q", out, errText)
		}
		f.now = f.now.Add(historyDedup * 2)
	}
	if api.checked[0] != "/api/postsale/agent/recovery/orders/o79/check" {
		t.Fatalf("rota = %v", api.checked)
	}
	if _, errText := callWith[recoveryIDInput, okOutput](t, f, "recuperar_enviado", recoveryIDInput{ID: "o79"}); errText != "" {
		t.Fatal(errText)
	}
	if got := f.historyOf(t, "5562977776666"); len(got) != 1 || got[0].Texto != reminderMsg {
		t.Fatalf("uma linha no histórico: %+v", got)
	}
}

func TestReminderNotSentUnlessReleased(t *testing.T) {
	for name, answer := range map[string]string{
		"pago":                `{"enviar":false,"motivo":"o Mercado Pago já tem um pagamento deste pedido: não envie","mensagem":"` + reminderMsg + `"}`,
		"servidor com erro":   "",
		"página do site":      "<!doctype html>",
		"liberado sem texto":  `{"enviar":true}`,
		"resposta sem enviar": `{}`,
	} {
		t.Run(name, func(t *testing.T) {
			api := &fakeRecovery{reminder: reminderItem, check: answer}
			f := newFixtureWith(t, modeLive, testToken, api.handler)
			callWith[struct{}, recoveryListOut](t, f, "recuperar_pedidos", struct{}{})
			out, errText := callWith[recoveryIDInput, recoveryCheckOut](t, f, "recuperar_conferir", recoveryIDInput{ID: "o79"})
			if errText != "" || out.Enviar || out.Mensagem != "" || len(f.historyOf(t, "5562977776666")) != 0 {
				t.Fatalf("não pode liberar: %+v %q", out, errText)
			}
		})
	}
}

func TestReminderDraftAndTestModes(t *testing.T) {
	for _, mode := range []string{modeDraft, modeTest} {
		api := &fakeRecovery{reminder: reminderItem, check: `{"enviar":true,"mensagem":"x"}`}
		f := newFixtureWith(t, mode, testToken, api.handler)
		callWith[struct{}, recoveryListOut](t, f, "recuperar_pedidos", struct{}{})
		out, _ := callWith[recoveryIDInput, recoveryCheckOut](t, f, "recuperar_conferir", recoveryIDInput{ID: "o79"})
		if out.Enviar || len(api.checked) != 0 {
			t.Fatalf("modo %s: telefone que não é de teste não é liberado nem marcado: %+v", mode, out)
		}
	}
}

const threeLines = "Oi, Caio! Vi que seu pedido #79 no site ainda tá esperando o Pix. Dá pra finalizar por aqui:\nhttps://www.collectatcg.com.br/pedido/o79\nQualquer dúvida me chama 🩷"

// Mensagem de três linhas: chega inteira, entra uma vez no histórico e a rodada seguinte
// não registra de novo por diferença de quebra de linha.
func TestReminderWithThreeLines(t *testing.T) {
	body, _ := json.Marshal(recoveryCheckOut{Enviar: true, Mensagem: threeLines})
	api := &fakeRecovery{reminder: reminderItem, check: string(body)}
	f := newFixtureWith(t, modeLive, testToken, api.handler)
	check := func() recoveryCheckOut {
		callWith[struct{}, recoveryListOut](t, f, "recuperar_pedidos", struct{}{})
		out, errText := callWith[recoveryIDInput, recoveryCheckOut](t, f, "recuperar_conferir", recoveryIDInput{ID: "o79"})
		if errText != "" {
			t.Fatal(errText)
		}
		return out
	}
	if out := check(); out.Mensagem != threeLines || strings.Count(out.Mensagem, "\n") != 2 {
		t.Fatalf("as três linhas chegam iguais: %q", out.Mensagem)
	}
	for _, other := range []string{strings.ReplaceAll(threeLines, "\n", " "), strings.ReplaceAll(threeLines, "\n", "\r\n"), strings.ReplaceAll(threeLines, "\n", "\n\n")} {
		b, _ := json.Marshal(recoveryCheckOut{Enviar: true, Mensagem: other})
		api.check = string(b)
		f.now = f.now.Add(historyDedup * 2)
		check()
	}
	if got := f.historyOf(t, "5562977776666"); len(got) != 1 || got[0].Texto != threeLines {
		t.Fatalf("a mesma mensagem, uma vez só: %+v", got)
	}
	api.check = `{"enviar":true,"mensagem":"outro texto"}`
	check()
	if got := f.historyOf(t, "5562977776666"); len(got) != 2 {
		t.Fatalf("texto diferente é outra mensagem: %+v", got)
	}
	for _, want := range []string{"Shift+Enter em cada quebra de linha", "sozinho na linha", "quebra de linha ou espaço é a mesma mensagem"} {
		if !strings.Contains(rules[rulesRecovery], want) {
			t.Errorf("regra sem %q", want)
		}
	}
}

func TestRecoveryFailureKeepsWhyAndOldMarks(t *testing.T) {
	api := &fakeRecovery{}
	f := newFixtureWith(t, modeLive, testToken, api.handler)
	if err := os.MkdirAll(filepath.Dir(f.app.recoverySkipPath()), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(f.app.recoverySkipPath(), []byte(`{"o77":true}`), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, errText := callWith[recoveryFailedInput, okOutput](t, f, "recuperar_falhou", recoveryFailedInput{ID: "o78", Erro: "O número +55 (11) 99999-8888 não está no WhatsApp"}); errText != "" {
		t.Fatal(errText)
	}
	out, _ := callWith[struct{}, recoveryListOut](t, f, "recuperar_pedidos", struct{}{})
	if len(out.Pedidos) != 0 {
		t.Fatalf("marca antiga e nova valem: %+v", out.Pedidos)
	}
	raw, _ := os.ReadFile(f.app.recoverySkipPath())
	if !strings.Contains(string(raw), `"o77": true`) || !strings.Contains(string(raw), "não está no WhatsApp") || !strings.Contains(string(raw), "2026-11-02T15:00:00-03:00") || strings.Contains(string(raw), "9999") {
		t.Fatalf("motivo e hora, sem telefone: %s", raw)
	}
}
