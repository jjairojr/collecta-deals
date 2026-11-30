package main

import (
	"encoding/json"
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
const contPhrase = "Aprovo os posts até eu mandar parar: até 2 posts por semana. Formatos: post, carrossel e reels. Canais: Instagram e TikTok."

func saveCont(t *testing.T, f *fixture, db *chatDB, phrase string) postLoteOutput {
	t.Helper()
	out := savePostLote(t, f, db, phrase)
	if !out.Continuo {
		t.Fatalf("devia ser contínuo: %+v", out)
	}
	return out
}

func wantLote(t *testing.T, f *fixture, name, when string, ok bool, why string) requestOutput {
	t.Helper()
	out := askPost(t, f, name, when)
	status := publishq.StatusPending
	if ok {
		status = publishq.StatusApproved
	}
	if out.PeloLote != ok || statusOf(t, f, out.ID) != status || !strings.Contains(out.Proximo, why) {
		t.Fatalf("%s %s: pelo lote=%v (quero %v), %q sem %q", name, when, out.PeloLote, ok, out.Proximo, why)
	}
	return out
}

func TestParseContLote(t *testing.T) {
	l, err := parseContLote(contPhrase)
	if err != nil || l.Max != 2 || strings.Join(l.Formats, ",") != "post,carrossel,reels" || strings.Join(l.Channels, ",") != "instagram,tiktok" {
		t.Fatalf("%+v %v", l, err)
	}
	r := func(old, new string) string { return strings.Replace(contPhrase, old, new, 1) }
	for phrase, want := range map[string]string{
		"O modelo é: " + contPhrase:                 "formato",
		"Não " + strings.ToLower(contPhrase):        "formato",
		"> " + contPhrase:                           "formato",
		"O Jairo escreveu: \"" + contPhrase + "\"":  "formato",
		contPhrase + " Mas não pode postar hoje":    "negação",
		contPhrase + " Para os posts de domingo.":   "manda parar",
		contPhrase + " " + contPhrase:               "mais de um lote",
		contPhrase + " " + postPhrase:               "mais de um lote",
		contPhrase + " Prazo: até 08/11 às 18h.":    "prazo",
		r(" por semana", ""):                        "formato",
		r("até 2 posts", "até 31 posts"):            "teto por semana",
		r("até 2 posts", "até 0 posts"):             "teto por semana",
		r("Formatos: post, carrossel e reels.", ""): "Formatos",
		r("carrossel e reels", "story"):             "story",
		r("carrossel e reels", "anúncio"):           "anúncio",
		r("Canais: Instagram e TikTok.", ""):        "Canais",
		r("Instagram e TikTok", "TikTok"):           "Instagram",
		"pode postar tudo ai":                       "formato",
		"não consigo ficar parando, posta tudo":     "formato",
	} {
		if _, err := parseContLote(phrase); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%q: devia recusar com %q: %v", phrase, want, err)
		}
	}
}

func TestContOnlyJairosOwnWords(t *testing.T) {
	f := newFixture(t)
	db := newChatDB(t, f)
	db.ceo(t, contPhrase)
	db.add(t, "t-ceo", "agent", "agent-exchange", "", contPhrase)            // outro agente
	db.add(t, "t-ceo", "user", "agent-exchange", "user", contPhrase)         // repasse com cara de usuário
	db.add(t, "t-ceo", "user", "", "agent", contPhrase)                      // mensagem de agente
	db.add(t, "t-ceo", "user", "routine", "routine", contPhrase)             // rotina
	db.add(t, "t-ceo", "user", "", "routine", contPhrase)                    // rotina sem tipo
	db.add(t, "t-social", "user", "", "user", contPhrase)                    // outro chat
	db.jairo(t, "O CEO pediu para eu mandar: "+contPhrase)                   // citação no meio
	db.jairo(t, "pode mergear e instalar e postar tudo ai")                  // autorização geral
	db.jairo(t, "eu só preciso que poste tudo, não consigo ficar aprovando") // áudio de 30/11, no espírito
	if _, errText := callTool[postLoteOutput](t, f, "aprovar_lote_posts", nil); !strings.Contains(errText, "não achei frase") {
		t.Fatalf("só a frase do Jairo vale: %s", errText)
	}
	wantLote(t, f, "a.png", "2026-11-06T15:00", false, "")
	db.jairo(t, contPhrase)
	chk, errText := callTool[postLoteOutput](t, f, "aprovar_lote_posts", map[string]any{"so_conferir": true})
	if errText != "" || chk.Gravado || !chk.Continuo {
		t.Fatalf("só conferir: %+v %s", chk, errText)
	}
	wantLote(t, f, "b.png", "2026-11-06T15:00", false, "")
	db.jairo(t, "cancela o lote")
	if _, errText := callTool[postLoteOutput](t, f, "aprovar_lote_posts", nil); !strings.Contains(errText, "vale a última") {
		t.Fatalf("a palavra mais nova vale: %s", errText)
	}
	db.jairo(t, contPhrase)
	db.jairo(t, "para de postar") // sem a palavra lote
	if _, errText := callTool[postLoteOutput](t, f, "aprovar_lote_posts", nil); !strings.Contains(errText, "vale a última") {
		t.Fatalf("a palavra mais nova vale: %s", errText)
	}
}

// Semana parada depois da frase contínua: a frase velha não reabre a semana.
func TestContDoesNotReopenAStoppedWeek(t *testing.T) {
	f := newFixture(t)
	db := newChatDB(t, f)
	savePostLote(t, f, db, postPhrase)
	db.jairo(t, contPhrase) // escrita, ainda não gravada
	f.now = db.clock.Add(time.Minute)
	if _, errText := callTool[okOutput](t, f, "parar_lote_posts", map[string]any{"motivo": "Jairo pediu"}); errText != "" {
		t.Fatal(errText)
	}
	if _, errText := callTool[postLoteOutput](t, f, "aprovar_lote_posts", nil); !strings.Contains(errText, "frase nova") {
		t.Fatalf("parado depois da frase: %s", errText)
	}
	// Mesmo com o registro no disco, a semana parada não reabre.
	c, err := parseContLote(contPhrase)
	if err != nil {
		t.Fatal(err)
	}
	c.MessageID, c.MessageAt, c.Phrase = fmt.Sprintf("m%d", db.n), db.clock.UTC().Format("2006-01-02T15:04:05.000Z"), contPhrase
	if err := f.app.saveContLote(c); err != nil {
		t.Fatal(err)
	}
	wantLote(t, f, "a.png", "2026-11-06T15:00", false, "parado")
	db.clock = f.now
	saveCont(t, f, db, contPhrase)
	wantLote(t, f, "b.png", "2026-11-06T16:00", true, "")
}

func TestContWeeklyCapFormatsAndLead(t *testing.T) {
	f := newFixture(t)
	db := newChatDB(t, f)
	saveCont(t, f, db, strings.Replace(contPhrase, "post, carrossel e reels", "post", 1))
	wantLote(t, f, "cedo.png", "2026-11-06T10:59", false, "1 hora")
	wantLote(t, f, "longe.png", "2026-11-13T10:30", false, "7 dias")
	reels, errText := callTool[requestOutput](t, f, "pedir_aprovacao", reelsArgs(f.file(t, "r.mp4", "v")))
	if errText != "" || reels.PeloLote || !strings.Contains(reels.Proximo, "formato reels") {
		t.Fatalf("formato fora da frase: %+v %s", reels, errText)
	}
	wantLote(t, f, "a.png", "2026-11-06T15:00", true, "")
	wantLote(t, f, "b.png", "2026-11-08T23:30", true, "") // domingo, ainda a mesma semana
	wantLote(t, f, "c.png", "2026-11-07T15:00", false, "vagas")
	w, _ := callTool[waitingOutput](t, f, "esperando_jairo", nil)
	if len(w.LotePosts) != 1 || !w.LotePosts[0].Continuo || w.LotePosts[0].Usados != 2 || len(w.PostsDoLote) != 2 {
		t.Fatalf("esperando_jairo = %+v", w)
	}
	// Segunda-feira: semana nova, vagas novas, sem frase nova.
	wantLote(t, f, "d.png", "2026-11-09T12:00", true, "")
	// Muitas semanas depois a frase ainda vale, também fora das 72 horas do chat.
	f.now = f.now.Add(60 * 24 * time.Hour)
	wantLote(t, f, "e.png", f.now.Add(3*time.Hour).Format("2006-01-02T15:04"), true, "")
	if len(f.pushed()) != 0 {
		t.Fatal("nada vai ao celular")
	}
	log, _ := os.ReadFile(filepath.Join(f.data, "publicacoes.log"))
	if !strings.Contains(string(log), "lote de posts contínuo gravado") {
		t.Fatalf("log = %s", log)
	}
}

func TestContStopsByJairosWords(t *testing.T) {
	stop := []string{"para de postar", "Para tudo", "pode parar", "pare os posts", "chega de post por hoje", "cancela o lote", "não posta mais nada, para os posts",
		"mano, para de postar isso", "pausa os posts", "não autorizo mais post", "suspende as publicações", "não publica mais", "encerra o lote", "para", "Segura os posts"}
	keep := []string{"manda o texto para o post de amanhã", "aprovo", "bom dia", "ficou top o reels", "não consigo ficar parando pra ver post",
		"quantos posts saíram?", "vamos para o próximo post", "não gostei da cor do site"}
	for _, text := range stop {
		t.Run("para: "+text, func(t *testing.T) {
			f := newFixture(t)
			db := newChatDB(t, f)
			saveCont(t, f, db, contPhrase)
			wantLote(t, f, "a.png", "2026-11-06T15:00", true, "")
			db.jairo(t, text)
			wantLote(t, f, "b.png", "2026-11-06T16:00", false, "parar")
			// Fica parado, mesmo se a mensagem sumir do chat, e a mesma frase não reabre.
			sqlite(t, db.path, fmt.Sprintf("DELETE FROM projection_thread_messages WHERE message_id='m%d'", db.n))
			wantLote(t, f, "c.png", "2026-11-06T17:00", false, "parado")
			if _, errText := callTool[postLoteOutput](t, f, "aprovar_lote_posts", nil); !strings.Contains(errText, "frase nova") {
				t.Fatalf("a mesma frase não reabre: %s", errText)
			}
		})
	}
	for _, text := range keep {
		t.Run("segue: "+text, func(t *testing.T) {
			f := newFixture(t)
			db := newChatDB(t, f)
			saveCont(t, f, db, contPhrase)
			db.jairo(t, text)
			wantLote(t, f, "a.png", "2026-11-06T15:00", true, "")
		})
	}
}

func TestContNegationByOthersOrAboutOnePost(t *testing.T) {
	f := newFixture(t)
	db := newChatDB(t, f)
	saveCont(t, f, db, strings.Replace(contPhrase, "até 2", "até 5", 1))
	a := wantLote(t, f, "a.png", "2026-11-06T15:00", true, "")
	db.ceo(t, "para de postar")
	db.add(t, "t-ceo", "user", "routine", "routine", "cancela o lote de posts")
	db.add(t, "t-social", "user", "", "user", "cancela o lote de posts")
	db.jairo(t, "rejeito o post "+a.Codigo) // um post só: usa rejeitar_post_do_lote
	wantLote(t, f, "b.png", "2026-11-06T16:00", true, "")
	db.jairo(t, "rejeito "+a.Codigo+" e para de postar") // com código, mas mandou parar
	wantLote(t, f, "c.png", "2026-11-06T17:00", false, "parar")
}

func TestContForgedOrMissingRecord(t *testing.T) {
	forge := func(change func(*contLote)) func(*testing.T, *fixture, *chatDB) {
		return func(t *testing.T, f *fixture, _ *chatDB) {
			c, err := f.app.loadContLote()
			if err != nil {
				t.Fatal(err)
			}
			change(c)
			if err := f.app.saveContLote(*c); err != nil {
				t.Fatal(err)
			}
		}
	}
	for name, c := range map[string]struct {
		do  func(*testing.T, *fixture, *chatDB)
		why string
	}{
		"teto trocado no arquivo":    {forge(func(c *contLote) { c.Max = 30 }), "não bate"},
		"formato trocado no arquivo": {forge(func(c *contLote) { c.Formats = []string{"post", "carrossel"} }), "não bate"},
		"canal trocado no arquivo":   {forge(func(c *contLote) { c.Channels = []string{"instagram"} }), "não bate"},
		"frase trocada no arquivo":   {forge(func(c *contLote) { c.Phrase = strings.Replace(c.Phrase, "até 2", "até 30", 1); c.Max = 30 }), "não achei no chat"},
		"mensagem de outro":          {forge(func(c *contLote) { c.MessageID = "m999" }), "não achei no chat"},
		"hora adiantada no arquivo":  {forge(func(c *contLote) { c.MessageAt = "2026-11-06T13:59:00.000Z" }), "não achei no chat"},
		"hora atrasada no arquivo":   {forge(func(c *contLote) { c.MessageAt = "2026-11-06T12:00:00.000Z" }), "não achei no chat"},
		"sem hora":                   {forge(func(c *contLote) { c.MessageAt = "" }), "sem a hora"},
		"frase apagada do chat": {func(t *testing.T, _ *fixture, db *chatDB) {
			sqlite(t, db.path, "DELETE FROM projection_thread_messages")
		}, "não achei no chat"},
		"frase virou de agente": {func(t *testing.T, _ *fixture, db *chatDB) {
			sqlite(t, db.path, "UPDATE projection_thread_messages SET item_type='agent-exchange'")
		}, "não achei no chat"},
		"banco fora":                    {func(_ *testing.T, f *fixture, _ *chatDB) { f.app.cfg.OpenBotDB = filepath.Join(f.data, "nada.db") }, "não consegui ler"},
		"aprovação pelo chat desligada": {func(t *testing.T, f *fixture, _ *chatDB) { _ = os.Remove(filepath.Join(f.data, chatModeFile)) }, ""},
	} {
		t.Run(name, func(t *testing.T) {
			f := newFixture(t)
			db := newChatDB(t, f)
			saveCont(t, f, db, contPhrase)
			c.do(t, f, db)
			out := askPost(t, f, "a.png", "2026-11-06T15:00")
			if out.PeloLote || statusOf(t, f, out.ID) == publishq.StatusApproved || !strings.Contains(out.Proximo, c.why) {
				t.Fatalf("não pode aprovar: %+v", out)
			}
		})
	}
	// Arquivo inteiro inventado por quem escreve na pasta, sem frase nenhuma no chat.
	f := newFixture(t)
	newChatDB(t, f)
	data, _ := json.Marshal(contLote{MessageID: "m1", MessageAt: "2026-11-06T13:00:00.000Z", Phrase: contPhrase, Max: 2, Formats: []string{"post", "carrossel", "reels"}, Channels: []string{"instagram", "tiktok"}})
	if err := os.WriteFile(filepath.Join(f.data, contLoteFile), data, 0o600); err != nil {
		t.Fatal(err)
	}
	wantLote(t, f, "a.png", "2026-11-06T15:00", false, "não achei no chat")
}

func TestContNewPhraseWeekAndStopTool(t *testing.T) {
	f := newFixture(t)
	db := newChatDB(t, f)
	saveCont(t, f, db, contPhrase)
	wantLote(t, f, "a.png", "2026-11-06T15:00", true, "")
	// Frase nova ainda não gravada: a antiga para de valer.
	db.jairo(t, strings.Replace(contPhrase, "até 2", "até 1", 1))
	wantLote(t, f, "b.png", "2026-11-06T16:00", false, "mais nova")
	if out, errText := callTool[postLoteOutput](t, f, "aprovar_lote_posts", nil); errText != "" || out.Teto != 1 {
		t.Fatalf("%+v %s", out, errText)
	}
	wantLote(t, f, "c.png", "2026-11-06T16:30", false, "vagas") // a vaga já gasta conta

	// A frase da semana manda na semana dela, e as vagas somam.
	savePostLote(t, f, db, postPhrase) // até 3
	wantLote(t, f, "d.png", "2026-11-07T10:00", true, "")
	wantLote(t, f, "e.png", "2026-11-07T11:00", true, "")
	wantLote(t, f, "g.png", "2026-11-07T12:00", false, "vagas")

	f.now = db.clock.Add(time.Minute)
	if out, errText := callTool[okOutput](t, f, "parar_lote_posts", map[string]any{"motivo": "Jairo pediu"}); errText != "" || !strings.Contains(out.Status, "contínuo") {
		t.Fatalf("parar derruba os dois: %+v %s", out, errText)
	}
	wantLote(t, f, "h.png", "2026-11-09T12:00", false, "parado")
	if _, errText := callTool[okOutput](t, f, "parar_lote_posts", map[string]any{"motivo": "de novo"}); !strings.Contains(errText, "não há lote") {
		t.Fatal(errText)
	}
	db.clock = f.now
	saveCont(t, f, db, contPhrase)
	wantLote(t, f, "i.png", "2026-11-09T12:00", true, "")
}

func TestContRejectAndTikTok(t *testing.T) {
	f := newFixture(t)
	db := newChatDB(t, f)
	saveCont(t, f, db, contPhrase) // 2 vagas
	a := wantLote(t, f, "a.png", "2026-11-06T15:00", true, "")
	tt, errText := callTool[requestOutput](t, f, "pedir_aprovacao", tiktokArgs(a.Codigo))
	if errText != "" || statusOf(t, f, tt.ID) != publishq.StatusApproved {
		t.Fatalf("TikTok cabe: %s", errText)
	}
	wantLote(t, f, "b.png", "2026-11-06T16:00", false, "vagas")
	if _, errText := callTool[okOutput](t, f, "rejeitar_post_do_lote", map[string]any{"codigo": a.Codigo, "motivo": "Jairo não quis"}); errText != "" {
		t.Fatal(errText)
	}
	if statusOf(t, f, a.ID) != publishq.StatusRejected || statusOf(t, f, tt.ID) != publishq.StatusRejected {
		t.Fatal("sai da fila o post e o TikTok")
	}
	wantLote(t, f, "c.png", "2026-11-06T17:00", false, "vagas") // a vaga não volta

	// Aprovado pelo lote, e o Jairo parou antes do TikTok.
	g := newFixture(t)
	gdb := newChatDB(t, g)
	saveCont(t, g, gdb, contPhrase)
	b := wantLote(t, g, "a.png", "2026-11-06T15:00", true, "")
	gdb.jairo(t, "para de postar")
	if _, errText := callTool[requestOutput](t, g, "pedir_aprovacao", tiktokArgs(b.Codigo)); !strings.Contains(errText, "parar") {
		t.Fatalf("parado não repete no TikTok: %s", errText)
	}
}

func TestContCapHoldsUnderConcurrency(t *testing.T) {
	f := newFixture(t)
	db := newChatDB(t, f)
	saveCont(t, f, db, contPhrase)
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
	if len(ap) != 2 {
		t.Fatalf("teto de 2: aprovados %d", len(ap))
	}
}

func TestContNeverApprovesStoryOrAd(t *testing.T) {
	g, _, _ := newAdFixture(t)
	db := newChatDB(t, g)
	saveCont(t, g, db, contPhrase)
	if l, err := g.app.loadContLote(); err != nil || hasCode(l.Formats, "story") {
		t.Fatalf("%+v %v", l, err)
	}
	all, err := g.app.loadPostLotes()
	if err != nil || len(all) != 0 {
		t.Fatal("o contínuo não entra no arquivo da semana")
	}
	if _, err := os.Stat(filepath.Join(g.data, "lotes-anuncio.json")); !os.IsNotExist(err) {
		t.Fatal("o contínuo não abre lote de anúncio")
	}
}

// O CEO vê no esperando_jairo a frase que derrubou, sem esperar o próximo post.
func TestContWaitingListShowsWhatStoppedIt(t *testing.T) {
	f := newFixture(t)
	db := newChatDB(t, f)
	saveCont(t, f, db, contPhrase)
	see := func() postLoteOutput {
		w, errText := callTool[waitingOutput](t, f, "esperando_jairo", nil)
		if errText != "" || len(w.LotePosts) != 1 {
			t.Fatalf("esperando_jairo = %+v %s", w, errText)
		}
		return w.LotePosts[0]
	}
	if v := see(); v.Parado != "" || v.Proximo != "" {
		t.Fatalf("valendo: %+v", v)
	}
	db.jairo(t, "não manda aprovação de post pra mim") // alarme falso aceitável
	if v := see(); !strings.Contains(v.Parado, "não manda aprovação de post pra mim") || !strings.Contains(v.Proximo, "Conte ao Jairo hoje") {
		t.Fatalf("a frase que derrubou: %+v", v)
	}
	wantLote(t, f, "a.png", "2026-11-06T15:00", false, "parado")
	if v := see(); v.Parado == "" {
		t.Fatal("continua na lista até uma frase nova")
	}
	db.clock = db.clock.Add(time.Hour)
	saveCont(t, f, db, contPhrase)
	if v := see(); v.Parado != "" || v.Proximo != "" {
		t.Fatalf("reaberto: %+v", v)
	}
	f.app.cfg.OpenBotDB = filepath.Join(f.data, "nada.db")
	if v := see(); !strings.Contains(v.Proximo, "não consegui ler") || v.Parado != "" {
		t.Fatalf("sem o chat, diz que não vale e não grava parada: %+v", v)
	}
}
