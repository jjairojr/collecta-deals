package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"opdeals/internal/adtestq"
	"opdeals/internal/publishq"
)

// panelTokens são os tokens que o painel de teste guarda.
func panelTokens(t *testing.T, f *fixture) []string {
	t.Helper()
	var out []string
	for _, name := range []string{"publishq.json", "adtests.json"} {
		data, err := os.ReadFile(filepath.Join(filepath.Dir(f.data), name))
		if err != nil {
			continue
		}
		var rows []struct {
			Token string `json:"token"`
		}
		if err := json.Unmarshal(data, &rows); err != nil {
			t.Fatal(err)
		}
		for _, r := range rows {
			if r.Token != "" {
				out = append(out, r.Token)
			}
		}
	}
	if len(out) == 0 {
		t.Fatal("o painel de teste devia ter tokens, senão o teste não prova nada")
	}
	return out
}

// assertNoToken varre tudo o que o Publicador grava.
func assertNoToken(t *testing.T, f *fixture) {
	t.Helper()
	tokens := panelTokens(t, f)
	_ = filepath.WalkDir(f.data, func(p string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		data, _ := os.ReadFile(p)
		for _, tok := range tokens {
			if strings.Contains(string(data), tok) {
				t.Errorf("token em texto em %s", filepath.Base(p))
			}
		}
		return nil
	})
}

func readTicket(t *testing.T, f *fixture, id string) chatTicket {
	t.Helper()
	data, err := os.ReadFile(f.app.ticketPath(id))
	if err != nil {
		t.Fatal(err)
	}
	var tk chatTicket
	if err := json.Unmarshal(data, &tk); err != nil {
		t.Fatal(err)
	}
	return tk
}

func TestTicketNeverStoresTheToken(t *testing.T) {
	f, _, _ := newAdFixture(t)
	db := newChatDB(t, f)
	post, _ := callTool[requestOutput](t, f, "pedir_aprovacao", postArgs(f, t, "arte.png"))
	ad, _ := callTool[proposeOutput](t, f, "propor_teste", proposeArgs(f.creatives(t), 150))
	assertNoToken(t, f)
	for _, id := range []string{post.ID, ad.ID} {
		if tk := readTicket(t, f, id); tk.Token != "" || tk.Sealed == "" {
			t.Fatalf("ticket pendente guarda só o selo: token=%v selo=%v", tk.Token != "", tk.Sealed != "")
		}
	}
	// A aprovação continua funcionando, e o selo sai do arquivo depois dela.
	db.ceo(t, "Post "+post.Codigo+" e teste "+ad.Codigo+".")
	db.jairo(t, "aprovo "+post.Codigo+" e aprovo "+ad.Codigo+", R$ 150")
	for _, c := range []string{post.Codigo, ad.Codigo} {
		if _, errText := decide(t, f, c, "aprovar", false); errText != "" {
			t.Fatal(errText)
		}
	}
	if a, _ := f.store.List(publishq.StatusApproved); len(a) != 1 {
		t.Fatalf("post aprovado = %d", len(a))
	}
	if a, _ := f.ads.List(adtestq.StatusApproved); len(a) != 1 {
		t.Fatalf("teste aprovado = %d", len(a))
	}
	for _, id := range []string{post.ID, ad.ID} {
		if tk := readTicket(t, f, id); tk.Token != "" || tk.Sealed != "" || tk.Decided != "aprovar" {
			t.Fatalf("ticket decidido não guarda token nem selo: %+v", tk.Decided)
		}
	}
	assertNoToken(t, f)
}

func TestLoteAndTiktokLeaveNoToken(t *testing.T) {
	f, _, _ := newAdFixture(t)
	db := newChatDB(t, f)
	gravaLote(t, f, db, lotePhrase)
	if out, _ := callTool[proposeOutput](t, f, "propor_teste", proposeArgs(f.creatives(t), 150)); !out.PeloLote {
		t.Fatalf("lote = %+v", out)
	}
	ig := approvedReels(t, f, db, f.file(t, "gravado.mp4", "video"))
	if _, errText := callTool[requestOutput](t, f, "pedir_aprovacao", tiktokArgs(ig.Codigo)); errText != "" {
		t.Fatal(errText)
	}
	assertNoToken(t, f)
}

// Ticket gravado antes do selo, com o token em texto: convertido na 1ª leitura,
// e continua podendo ser aprovado.
func TestOldTicketsAreConverted(t *testing.T) {
	f := newFixture(t)
	db := newChatDB(t, f)
	out, _ := callTool[requestOutput](t, f, "pedir_aprovacao", postArgs(f, t, "arte.png"))
	old := readTicket(t, f, out.ID)
	old.Sealed, old.Token = "", panelTokens(t, f)[0]
	decided := old
	decided.ID, decided.Code, decided.Decided = "ffffff0000000000", "FFFFFF", "aprovar"
	for _, tk := range []chatTicket{old, decided} {
		data, _ := json.Marshal(tk)
		if err := os.WriteFile(f.app.ticketPath(tk.ID), data, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	if _, errText := callTool[waitingOutput](t, f, "esperando_jairo", nil); errText != "" {
		t.Fatal(errText)
	}
	assertNoToken(t, f)
	if tk := readTicket(t, f, decided.ID); tk.Sealed != "" || tk.Decided != "aprovar" {
		t.Fatal("ticket decidido não precisa de selo")
	}
	db.ceo(t, "Peça "+out.Codigo+".")
	db.jairo(t, "aprovo")
	if _, errText := decide(t, f, out.Codigo, "aprovar", false); errText != "" {
		t.Fatal(errText)
	}
}

// Quem só escreve no ticket não consegue mudar o que o Jairo aprovou.
func TestTamperedTicketDoesNotOpen(t *testing.T) {
	changes := map[string]func(*chatTicket){
		"verba":    func(x *chatTicket) { x.BudgetReais = 30 },
		"resumo":   func(x *chatTicket) { x.Summary += " x" },
		"arquivos": func(x *chatTicket) { x.Files = append(x.Files, "/outro.png") },
		"selo":     func(x *chatTicket) { x.Sealed = "AAAA" },
	}
	for name, change := range changes {
		f, _, _ := newAdFixture(t)
		db := newChatDB(t, f)
		ad, _ := callTool[proposeOutput](t, f, "propor_teste", proposeArgs(f.creatives(t), 150))
		tk := readTicket(t, f, ad.ID)
		change(&tk)
		data, _ := json.Marshal(tk)
		_ = os.WriteFile(f.app.ticketPath(tk.ID), data, 0o600)
		db.ceo(t, "Teste "+ad.Codigo+".")
		db.jairo(t, "aprovo "+ad.Codigo+" R$ 150, ou R$ 30")
		if _, errText := decide(t, f, ad.Codigo, "aprovar", false); !strings.Contains(errText, "não abre") {
			t.Errorf("%s alterado devia recusar: %q", name, errText)
		}
		if a, _ := f.ads.List(adtestq.StatusApproved); len(a) != 0 {
			t.Errorf("%s: aprovou com ticket alterado", name)
		}
	}
	// Selo de um pedido não serve em outro.
	f := newFixture(t)
	a := chatTicket{Kind: kindPost, ID: "aaaaaa11", Code: "AAAAAA", Token: "token-a", CreatedAt: time.Now()}
	sealed, err := f.app.sealToken(a)
	if err != nil {
		t.Fatal(err)
	}
	b := a
	b.ID, b.Code, b.Token, b.Sealed = "bbbbbb22", "BBBBBB", "", sealed
	if _, err := f.app.openToken(b); !errors.Is(err, errSealOpen) {
		t.Fatalf("selo trocado = %v", err)
	}
	a.Sealed = sealed
	if tok, err := f.app.openToken(a); err != nil || tok != "token-a" {
		t.Fatalf("o selo certo abre: %v", err)
	}
}

func TestApprovalKey(t *testing.T) {
	f := newFixture(t)
	db := newChatDB(t, f)
	out, _ := callTool[requestOutput](t, f, "pedir_aprovacao", postArgs(f, t, "arte.png"))
	key := f.app.sealKeyPath()
	if info, err := os.Stat(key); err != nil || info.Mode().Perm() != 0o600 || strings.HasPrefix(key, f.data) {
		t.Fatalf("chave privada: 600 e fora da pasta do Publicador (%v)", err)
	}
	db.ceo(t, "Peça "+out.Codigo+".")
	db.jairo(t, "aprovo")
	// Sem a chave privada ninguém abre, mas ainda se pede (só a pública é usada).
	if err := os.Rename(key, key+".fora"); err != nil {
		t.Fatal(err)
	}
	if _, errText := decide(t, f, out.Codigo, "aprovar", false); !strings.Contains(errText, "chave de aprovação") {
		t.Fatalf("sem chave = %q", errText)
	}
	if o, errText := callTool[requestOutput](t, f, "pedir_aprovacao", postArgs(f, t, "b.png")); errText != "" || o.Codigo == "" {
		t.Fatalf("pedir não precisa da privada: %s", errText)
	}
	if _, err := os.Stat(key); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("não pode criar outra chave quando a pública já existe")
	}
	_ = os.Rename(key+".fora", key)
	// Chave aberta para outros usuários não é aceita.
	_ = os.Chmod(key, 0o644)
	if _, errText := decide(t, f, out.Codigo, "aprovar", false); !strings.Contains(errText, "600") {
		t.Fatalf("permissão aberta = %q", errText)
	}
	_ = os.Chmod(key, 0o600)
	if _, errText := decide(t, f, out.Codigo, "aprovar", false); errText != "" {
		t.Fatal(errText)
	}
}

// Sem conseguir selar, o token não vai ao arquivo: o pedido falha.
func TestNoPlainTextFallback(t *testing.T) {
	f := newFixture(t)
	newChatDB(t, f)
	if err := os.WriteFile(f.app.sealPublicPath(), []byte("lixo"), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, errText := callTool[requestOutput](t, f, "pedir_aprovacao", postArgs(f, t, "arte.png")); !strings.Contains(errText, "não guardei") {
		t.Fatalf("erro = %q", errText)
	}
	assertNoToken(t, f)
}

func TestErrorsNeverCarryTheToken(t *testing.T) {
	f := newFixture(t)
	const tok = "0123456789abcdef0123456789abcdef"
	path := "/api/aprovar/x?acao=aprovar&t=" + tok
	err := f.app.call(context.Background(), http.MethodPost, path, nil, nil)
	if err == nil || strings.Contains(err.Error(), tok) || !strings.Contains(err.Error(), "t=***") {
		t.Fatalf("resposta de erro = %v", err)
	}
	f.app.cfg.OpdealsURL = "http://127.0.0.1:1"
	err = f.app.call(context.Background(), http.MethodPost, path, nil, nil)
	if err == nil || strings.Contains(err.Error(), tok) || !strings.Contains(err.Error(), "fora do ar") {
		t.Fatalf("painel fora do ar = %v", err)
	}
}
