package main

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"opdeals/internal/publishq"
)

// f.now é sexta 06/11/2026 10:00; a semana é 02/11 a 08/11.
const postPhrase = "Aprovo os posts da semana de 02/11 a 08/11: até 3 posts. Formatos: post, carrossel e reels. Canais: Instagram e TikTok. Prazo: até 08/11 às 18h."

func savePostLote(t *testing.T, f *fixture, db *chatDB, phrase string) postLoteOutput {
	t.Helper()
	db.jairo(t, phrase)
	out, errText := callTool[postLoteOutput](t, f, "aprovar_lote_posts", nil)
	if errText != "" || !out.Gravado {
		t.Fatalf("gravar lote: %+v %s", out, errText)
	}
	return out
}

func askPost(t *testing.T, f *fixture, name, when string) requestOutput {
	t.Helper()
	args := postArgs(f, t, name)
	args["publicar_em"] = when
	out, errText := callTool[requestOutput](t, f, "pedir_aprovacao", args)
	if errText != "" {
		t.Fatal(errText)
	}
	return out
}

func statusOf(t *testing.T, f *fixture, id string) string {
	t.Helper()
	all, _ := f.store.List("")
	for _, it := range all {
		if it.ID == id {
			return it.Status
		}
	}
	return "sumiu"
}

func TestParsePostLote(t *testing.T) {
	now := time.Date(2026, 11, 6, 10, 0, 0, 0, saoPaulo)
	l, err := parsePostLote(postPhrase, now)
	if err != nil || l.Max != 3 || strings.Join(l.Formats, ",") != "post,carrossel,reels" || strings.Join(l.Channels, ",") != "instagram,tiktok" || !l.Until.Equal(time.Date(2026, 11, 8, 18, 0, 0, 0, saoPaulo)) {
		t.Fatalf("lote = %+v %v", l, err)
	}
	if l, err := parsePostLote(strings.Replace(postPhrase, " às 18h", "", 1), now); err != nil || l.Until.Hour() != 23 || l.Until.Minute() != 59 {
		t.Fatalf("sem hora vale o dia todo: %+v %v", l, err)
	}
	if l, err := parsePostLote("Aprovo os posts da semana de 28/12 a 03/01: até 5 posts. Formatos: post. Canais: Instagram. Prazo: até 03/01 às 20:30", time.Date(2026, 12, 27, 9, 0, 0, 0, saoPaulo)); err != nil || l.To != "2027-01-03" || l.Until.Year() != 2027 {
		t.Fatalf("virada do ano: %+v %v", l, err)
	}
	r := func(old, new string) string { return strings.Replace(postPhrase, old, new, 1) }
	for phrase, want := range map[string]string{
		"O modelo é: " + postPhrase:                 "formato",
		"Não " + strings.ToLower(postPhrase):        "formato",
		postPhrase + " Mas não pode postar hoje":    "negação",
		postPhrase + " " + postPhrase:               "mais de uma semana",
		r("02/11 a 08/11", "03/11 a 09/11"):         "segunda a domingo",
		r("02/11 a 08/11", "26/10 a 01/11"):         "já passou",
		r("até 3 posts", "até 31 posts"):            "teto do lote",
		r("até 3 posts", "até 0 posts"):             "teto do lote",
		r("Formatos: post, carrossel e reels.", ""): "Formatos",
		r("carrossel e reels", "story"):             "story",
		r("Canais: Instagram e TikTok.", ""):        "Canais",
		r("Instagram e TikTok", "TikTok"):           "Instagram",
		r("Instagram e TikTok", "Facebook"):         "facebook",
		r(" Prazo: até 08/11 às 18h.", ""):          "Prazo",
		r("até 08/11 às 18h", "até 09/11"):          "dentro da semana",
		r("até 08/11 às 18h", "até 05/11"):          "já passou",
		r("às 18h", "às 25h"):                       "horário",
		"pode postar tudo ai":                       "formato",
	} {
		if _, err := parsePostLote(phrase, now); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%q: devia recusar com %q: %v", phrase, want, err)
		}
	}
}

func TestPostLoteOnlyJairosOwnWords(t *testing.T) {
	f := newFixture(t)
	db := newChatDB(t, f)
	db.ceo(t, postPhrase)
	db.add(t, "t-ceo", "agent", "agent-exchange", "", postPhrase)
	db.add(t, "t-ceo", "user", "routine", "routine", postPhrase)
	db.add(t, "t-social", "user", "", "user", postPhrase)
	db.jairo(t, "pode mergear e instalar e postar tudo ai")
	if _, errText := callTool[postLoteOutput](t, f, "aprovar_lote_posts", nil); !strings.Contains(errText, "não achei frase") {
		t.Fatalf("só a frase do Jairo vale: %s", errText)
	}
	db.jairo(t, postPhrase)
	chk, errText := callTool[postLoteOutput](t, f, "aprovar_lote_posts", map[string]any{"so_conferir": true})
	if errText != "" || chk.Gravado {
		t.Fatalf("só conferir: %+v %s", chk, errText)
	}
	if out := askPost(t, f, "a.png", "2026-11-06T15:00"); out.PeloLote {
		t.Fatal("só conferir não pode aprovar nada")
	}
	// Ele mudou de ideia antes de o lote ser gravado.
	db.jairo(t, "cancela o lote")
	if _, errText := callTool[postLoteOutput](t, f, "aprovar_lote_posts", nil); !strings.Contains(errText, "vale a última") {
		t.Fatalf("a palavra mais nova vale: %s", errText)
	}
}

func TestPostLoteApprovesOnlyWhatFits(t *testing.T) {
	f := newFixture(t)
	db := newChatDB(t, f)
	savePostLote(t, f, db, strings.Replace(postPhrase, "post, carrossel e reels", "post", 1))
	in := askPost(t, f, "a.png", "2026-11-06T15:00")
	if !in.PeloLote || in.Codigo == "" || statusOf(t, f, in.ID) != publishq.StatusApproved {
		t.Fatalf("cabe no lote: %+v", in)
	}
	for name, when := range map[string]string{"cedo.png": "2026-11-06T10:59", "prazo.png": "2026-11-08T18:01", "semana.png": "2026-11-09T12:00"} {
		out := askPost(t, f, name, when)
		if out.PeloLote || statusOf(t, f, out.ID) != publishq.StatusPending {
			t.Errorf("%s fora da frase devia pedir código: %+v", when, out)
		}
	}
	reels, errText := callTool[requestOutput](t, f, "pedir_aprovacao", reelsArgs(f.file(t, "r.mp4", "v")))
	if errText != "" || reels.PeloLote || !strings.Contains(reels.Proximo, "formato reels") || statusOf(t, f, reels.ID) != publishq.StatusPending {
		t.Fatalf("formato fora da frase: %+v %s", reels, errText)
	}
	// O que ficou de fora ainda se aprova pelo código.
	db.ceo(t, "Reels "+reels.Codigo)
	db.jairo(t, "aprovo")
	if _, errText := decide(t, f, reels.Codigo, "aprovar", false); errText != "" {
		t.Fatal(errText)
	}
	log, _ := os.ReadFile(filepath.Join(f.data, "publicacoes.log"))
	if !strings.Contains(string(log), "aprovar pelo lote de posts") || !strings.Contains(string(log), in.ID) {
		t.Fatalf("log = %s", log)
	}
	w, _ := callTool[waitingOutput](t, f, "esperando_jairo", nil)
	if len(w.LotePosts) != 1 || w.LotePosts[0].Usados != 1 || len(w.PostsDoLote) != 1 || w.PostsDoLote[0].Codigo != in.Codigo {
		t.Fatalf("esperando_jairo = %+v", w)
	}
	if len(f.pushed()) != 0 {
		t.Fatal("nada vai ao celular")
	}
}

func TestPostLoteCapHoldsUnderConcurrency(t *testing.T) {
	f := newFixture(t)
	db := newChatDB(t, f)
	savePostLote(t, f, db, postPhrase)
	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		path := f.file(t, fmt.Sprintf("p%d.png", i), fmt.Sprint(i))
		wg.Add(1)
		go func() {
			defer wg.Done()
			args := reelsArgs(path)
			args["formato"] = "post"
			_, _ = callTool[requestOutput](t, f, "pedir_aprovacao", args)
		}()
	}
	wg.Wait()
	ap, _ := f.store.List(publishq.StatusApproved)
	pe, _ := f.store.List(publishq.StatusPending)
	if len(ap) != 3 || len(pe) != 5 {
		t.Fatalf("teto de 3: aprovados %d, com código %d", len(ap), len(pe))
	}
}

func TestPostLoteTikTokNeedsThePhraseAndASlot(t *testing.T) {
	f := newFixture(t)
	db := newChatDB(t, f)
	savePostLote(t, f, db, postPhrase) // 3 vagas
	a := askPost(t, f, "a.png", "2026-11-06T15:00")
	tt, errText := callTool[requestOutput](t, f, "pedir_aprovacao", tiktokArgs(a.Codigo))
	if errText != "" || statusOf(t, f, tt.ID) != publishq.StatusApproved {
		t.Fatalf("TikTok dentro do lote: %s", errText)
	}
	b := askPost(t, f, "b.png", "2026-11-06T16:00") // 3ª vaga
	if !b.PeloLote {
		t.Fatal("a terceira vaga ainda cabe")
	}
	if _, errText := callTool[requestOutput](t, f, "pedir_aprovacao", tiktokArgs(b.Codigo)); !strings.Contains(errText, "vagas") {
		t.Fatalf("sem vaga não repete no TikTok: %s", errText)
	}

	g := newFixture(t)
	gdb := newChatDB(t, g)
	savePostLote(t, g, gdb, strings.Replace(postPhrase, "Instagram e TikTok", "Instagram", 1))
	c := askPost(t, g, "c.png", "2026-11-06T15:00")
	if _, errText := callTool[requestOutput](t, g, "pedir_aprovacao", tiktokArgs(c.Codigo)); !strings.Contains(errText, "canal tiktok") {
		t.Fatalf("TikTok fora da frase: %s", errText)
	}
	// Peça aprovada uma a uma pelo Jairo segue indo ao TikTok como antes.
	out := askPost(t, g, "d.png", "2026-11-06T10:30")
	gdb.ceo(t, "Peça "+out.Codigo)
	gdb.jairo(t, "aprovo")
	if _, errText := decide(t, g, out.Codigo, "aprovar", false); errText != "" {
		t.Fatal(errText)
	}
	if _, errText := callTool[requestOutput](t, g, "pedir_aprovacao", tiktokArgs(out.Codigo)); errText != "" {
		t.Fatalf("aprovada pelo código não depende do lote: %s", errText)
	}
}

func TestPostLoteCanBeRejectedAndStopped(t *testing.T) {
	f := newFixture(t)
	db := newChatDB(t, f)
	savePostLote(t, f, db, postPhrase)
	a := askPost(t, f, "a.png", "2026-11-06T15:00")
	tt, _ := callTool[requestOutput](t, f, "pedir_aprovacao", tiktokArgs(a.Codigo))
	if _, errText := callTool[okOutput](t, f, "rejeitar_post_do_lote", map[string]any{"codigo": a.Codigo, "motivo": "Jairo não quis"}); errText != "" {
		t.Fatal(errText)
	}
	if statusOf(t, f, a.ID) != publishq.StatusRejected || statusOf(t, f, tt.ID) != publishq.StatusRejected {
		t.Fatal("sai da fila o post e a repetição no TikTok")
	}
	if _, errText := callTool[requestOutput](t, f, "pedir_aprovacao", tiktokArgs(a.Codigo)); !strings.Contains(errText, "não foi aprovado") {
		t.Fatalf("rejeitado não vai ao TikTok: %s", errText)
	}
	// Rejeitar não devolve vaga: 2 gastas, sobra 1.
	b := askPost(t, f, "b.png", "2026-11-06T16:00")
	if c := askPost(t, f, "c.png", "2026-11-06T17:00"); !b.PeloLote || c.PeloLote {
		t.Fatal("a vaga rejeitada não volta")
	}
	// Post que já começou a ser postado, ou já saiu, não é tocado.
	if _, err := f.store.Claim(b.ID); err != nil {
		t.Fatal(err)
	}
	if _, errText := callTool[okOutput](t, f, "rejeitar_post_do_lote", map[string]any{"codigo": b.Codigo, "motivo": "tarde"}); !strings.Contains(errText, "não saiu da fila") {
		t.Fatalf("postando agora: %s", errText)
	}
	if _, err := f.store.Published(b.ID, "https://instagram.com/p/x"); err != nil {
		t.Fatal(err)
	}
	_, _ = callTool[okOutput](t, f, "rejeitar_post_do_lote", map[string]any{"codigo": b.Codigo, "motivo": "tarde"})
	if statusOf(t, f, b.ID) != publishq.StatusPublished {
		t.Fatal("nada apaga post publicado")
	}
	if _, errText := callTool[okOutput](t, f, "rejeitar_post_do_lote", map[string]any{"codigo": "ABCDEF", "motivo": "x"}); errText == "" {
		t.Fatal("código fora do lote")
	}

	g := newFixture(t)
	gdb := newChatDB(t, g)
	savePostLote(t, g, gdb, postPhrase)
	g.now = gdb.clock.Add(time.Minute)
	if _, errText := callTool[okOutput](t, g, "parar_lote_posts", map[string]any{"motivo": "Jairo pediu"}); errText != "" {
		t.Fatal(errText)
	}
	if out := askPost(t, g, "a.png", "2026-11-06T15:00"); out.PeloLote || !strings.Contains(out.Proximo, "parado") {
		t.Fatalf("parado pede código: %+v", out)
	}
	if _, errText := callTool[postLoteOutput](t, g, "aprovar_lote_posts", nil); !strings.Contains(errText, "frase nova") {
		t.Fatalf("a mesma frase não reabre: %s", errText)
	}
	gdb.clock = g.now
	savePostLote(t, g, gdb, postPhrase)
	if out := askPost(t, g, "b.png", "2026-11-06T15:00"); !out.PeloLote {
		t.Fatal("frase nova reabre")
	}
}

func TestNoPostLoteNothingChanges(t *testing.T) {
	f := newFixture(t)
	newChatDB(t, f)
	out := askPost(t, f, "a.png", "2026-11-06T15:00")
	if out.PeloLote || strings.Contains(out.Proximo, "lote") || statusOf(t, f, out.ID) != publishq.StatusPending {
		t.Fatalf("sem lote segue o código: %+v", out)
	}
	// Lote de anúncios não aprova post.
	g, _, _ := newAdFixture(t)
	db := newChatDB(t, g)
	gravaLote(t, g, db, lotePhrase)
	if out := askPost(t, g, "b.png", "2026-11-06T15:00"); out.PeloLote {
		t.Fatal("lote de anúncios não vale para post")
	}
}

// Outro processo está gastando vaga: este espera a trava antes de contar.
func TestPostLoteWaitsForTheOtherProcess(t *testing.T) {
	f := newFixture(t)
	db := newChatDB(t, f)
	savePostLote(t, f, db, strings.Replace(postPhrase, "até 3 posts", "até 1 post", 1))
	args := postArgs(f, t, "a.png")
	done := make(chan requestOutput, 1)
	err := f.app.withPostLoteLock(func() error {
		go func() {
			out, _ := callTool[requestOutput](t, f, "pedir_aprovacao", args)
			done <- out
		}()
		select {
		case out := <-done:
			t.Errorf("contou a vaga sem esperar a trava: %v", out.PeloLote)
			done <- out
		case <-time.After(300 * time.Millisecond):
		}
		// O outro processo gasta a única vaga enquanto segura a trava.
		return f.app.saveTicket(chatTicket{Kind: kindPost, ID: "eeeeee0000000000", Code: "EEEEEE", Decided: "aprovar", PostLote: "2026-11-02", CreatedAt: f.now})
	})
	if err != nil {
		t.Fatal(err)
	}
	if out := <-done; out.PeloLote || !strings.Contains(out.Proximo, "vagas") {
		t.Fatalf("a vaga já tinha ido: %+v", out)
	}
}
