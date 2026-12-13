package api

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	writeCodeHeader    = "X-Write-Code"
	writeAttemptHeader = "X-Write-Attempt"

	writeKeep = 24 * time.Hour
	// A resposta inteira só serve para a repetição imediata; depois basta o estado.
	writeReplyKeep  = time.Hour
	writeReplyMax   = 256 << 10
	writeLimit      = 5000
	writeTimeout    = 60 * time.Second
	writeBodyMemory = 1 << 20
	writeBodyMax    = 4 << 20

	writeBadCode  = "Código de envio inválido. Recarregue a página e tente de novo."
	writeCutBody  = "O envio não chegou inteiro. Nada foi gravado. Tente de novo."
	writeBigBody  = "O envio passou do tamanho máximo. Nada foi gravado."
	writeReused   = "Esse código de envio já foi usado em outra gravação. Atualize a lista e confira."
	writeEntered  = "Esta gravação já entrou. Atualize a lista."
	writeUnknown  = "Não dá para saber se entrou. Atualize a página e confira a lista."
	writeRefused  = "Esta gravação foi recusada. Atualize a lista e tente de novo."
	writeNotNoted = "Não salvou, e nada foi gravado. Pode tocar de novo. Se falhar outra vez, anote a venda no papel (item, quantidade e preço) e lance depois."
)

type writeState string

const (
	writeStarted writeState = "started"
	writeDone    writeState = "entered"
	writeDenied  writeState = "refused"
)

// writeRecord é tudo o que vai para o disco: nada da resposta nem do conteúdo.
type writeRecord struct {
	Code    string     `json:"code"`
	Attempt int        `json:"attempt"`
	Hash    string     `json:"hash"`
	State   writeState `json:"state"`
	At      time.Time  `json:"at"`
}

type writeReply struct {
	status int
	header http.Header
	body   []byte
	// A recusa veio depois de gravar uma parte: repetir pode gravar em dobro.
	half bool
}

type writeEntry struct {
	writeRecord
	running chan struct{}
	reply   *writeReply
}

// writeGuard faz cada gravação do painel acontecer uma vez por código. A repetição
// recebe a resposta guardada; depois de reiniciar, o arquivo diz se entrou.
type writeGuard struct {
	mu      sync.Mutex
	loaded  bool
	path    string
	entries map[string]*writeEntry
	now     func() time.Time
	timeout time.Duration
	max     int
}

func (g *writeGuard) clock() time.Time {
	if g.now != nil {
		return g.now()
	}
	return time.Now()
}

func (g *writeGuard) limit() time.Duration {
	if g.timeout > 0 {
		return g.timeout
	}
	return writeTimeout
}

func (g *writeGuard) room() int {
	if g.max > 0 {
		return g.max
	}
	return writeLimit
}

// load lê o arquivo uma vez. Arquivo estragado é separado e o guarda começa vazio: o
// mesmo servidor atende a loja e não pode deixar de ligar por isso.
func (g *writeGuard) load(path string) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.loaded {
		return
	}
	g.loaded, g.path = true, path
	g.entries = map[string]*writeEntry{}
	if g.path == "" {
		return
	}
	body, err := os.ReadFile(g.path)
	if errors.Is(err, os.ErrNotExist) {
		return
	}
	var saved []writeRecord
	if err == nil {
		err = json.Unmarshal(body, &saved)
	}
	if err != nil {
		aside := g.path + ".estragado-" + g.clock().Format("20060102-150405")
		fmt.Printf("[ENVIOS] arquivo ilegível, separado em %s: %v (mover: %v)\n", filepath.Base(aside), err, os.Rename(g.path, aside))
		return
	}
	for _, rec := range saved {
		if creditCode.MatchString(rec.Code) {
			g.entries[rec.Code] = &writeEntry{writeRecord: rec}
		}
	}
}

// save troca o arquivo inteiro. Quem chama segura mu.
func (g *writeGuard) save() error {
	if g.path == "" {
		return nil
	}
	all := make([]writeRecord, 0, len(g.entries))
	for _, e := range g.entries {
		all = append(all, e.writeRecord)
	}
	body, err := json.Marshal(all)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(g.path), 0o755); err != nil {
		return err
	}
	tmp := g.path + ".tmp"
	if err := os.WriteFile(tmp, body, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, g.path)
}

// tidy apaga o que venceu e, sem vaga, o mais velho já terminado. Quem chama segura mu.
func (g *writeGuard) tidy(now time.Time) {
	var oldest *writeEntry
	for code, e := range g.entries {
		if e.running != nil {
			continue
		}
		if now.Sub(e.At) >= writeKeep {
			delete(g.entries, code)
			continue
		}
		if now.Sub(e.At) >= writeReplyKeep {
			e.reply = nil
		}
		if oldest == nil || e.At.Before(oldest.At) {
			oldest = e
		}
	}
	if oldest != nil && len(g.entries) >= g.room() {
		delete(g.entries, oldest.Code)
	}
}

// claim decide o que fazer com o envio: gravar (entry), esperar o que está em andamento
// (wait) ou só responder (reply).
func (g *writeGuard) claim(code, hash string, attempt int) (entry *writeEntry, wait <-chan struct{}, reply *writeReply) {
	g.mu.Lock()
	defer g.mu.Unlock()
	now := g.clock()
	e := g.entries[code]
	if e != nil {
		switch {
		case e.Hash != hash:
			return nil, nil, writeNotice(http.StatusConflict, writeReused)
		case e.running != nil:
			return nil, e.running, nil
		case e.State != writeDenied || attempt <= e.Attempt:
			return nil, nil, e.answer(attempt)
		}
	} else {
		g.tidy(now)
		e = &writeEntry{writeRecord: writeRecord{Code: code, Hash: hash}}
	}
	before, known := *e, g.entries[code] != nil
	e.Attempt, e.State, e.At, e.reply = attempt, writeStarted, now, nil
	g.entries[code] = e
	if err := g.save(); err != nil {
		fmt.Printf("[ENVIOS] gravação recusada, arquivo não aceita escrita: %v\n", err)
		if *e = before; !known {
			delete(g.entries, code)
		}
		return nil, nil, writeNotice(http.StatusServiceUnavailable, writeNotNoted)
	}
	e.running = make(chan struct{})
	return e, nil, nil
}

// answer responde a uma repetição sem gravar de novo. Quem chama segura mu.
func (e *writeEntry) answer(attempt int) *writeReply {
	if e.reply != nil && (e.State != writeStarted || attempt <= e.Attempt) {
		return e.reply
	}
	switch e.State {
	case writeDone:
		return writeNotice(http.StatusConflict, writeEntered)
	case writeDenied:
		return writeNotice(http.StatusConflict, writeRefused)
	}
	return writeNotice(http.StatusConflict, writeUnknown)
}

// finish anota o resultado. reply nil, erro do servidor ou recusa com parte gravada: não dá para saber.
func (g *writeGuard) finish(e *writeEntry, reply *writeReply) {
	g.mu.Lock()
	defer g.mu.Unlock()
	e.At = g.clock()
	if reply != nil {
		switch {
		case reply.status < 400:
			e.State = writeDone
		case reply.status < 500 && !reply.half:
			e.State = writeDenied
		}
		if len(reply.body) <= writeReplyMax {
			e.reply = reply
		}
	}
	// A gravação já aconteceu: a falha daqui não vira erro na tela.
	if err := g.save(); err != nil {
		fmt.Printf("[ENVIOS] resultado só na memória: %v\n", err)
	}
	close(e.running)
	e.running = nil
}

func (g *writeGuard) after(ctx context.Context, code string, attempt int, wait <-chan struct{}) *writeReply {
	timer := time.NewTimer(g.limit())
	defer timer.Stop()
	select {
	case <-wait:
	case <-timer.C:
		return writeNotice(http.StatusConflict, writeUnknown)
	case <-ctx.Done():
		return writeNotice(http.StatusConflict, writeUnknown)
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	if e := g.entries[code]; e != nil {
		return e.answer(attempt)
	}
	return writeNotice(http.StatusConflict, writeUnknown)
}

func writeNotice(status int, message string) *writeReply {
	body, _ := json.Marshal(map[string]string{"message": message})
	return &writeReply{status: status, header: http.Header{"Content-Type": {"application/json"}}, body: body}
}

func (p *writeReply) send(w http.ResponseWriter) {
	for k, v := range p.header {
		w.Header()[k] = v
	}
	w.WriteHeader(p.status)
	_, _ = w.Write(p.body)
}

// replyRecorder junta a resposta da rota, para guardar antes de mandar.
type replyRecorder struct {
	http.ResponseWriter
	header http.Header
	status int
	body   bytes.Buffer
	half   bool
}

func (r *replyRecorder) Header() http.Header { return r.header }

func (r *replyRecorder) WriteHeader(status int) {
	if r.status == 0 {
		r.status = status
	}
}

func (r *replyRecorder) Write(p []byte) (int, error) {
	r.WriteHeader(http.StatusOK)
	return r.body.Write(p)
}

func (r *replyRecorder) Unwrap() http.ResponseWriter { return r.ResponseWriter }

func (r *replyRecorder) reply() *writeReply {
	r.WriteHeader(http.StatusOK)
	return &writeReply{status: r.status, header: r.header, body: r.body.Bytes(), half: r.half}
}

// halfWritten avisa o guarda que a rota vai responder erro depois de já ter gravado
// alguma coisa. Toda recusa (4xx) que pode vir depois de uma gravação precisa dela.
func halfWritten(w http.ResponseWriter) {
	if rec, ok := w.(*replyRecorder); ok {
		rec.half = true
	}
}

// O crédito da Arena tem guarda próprio; os demais não gravam nada. O rascunho do
// checkout tem dado pessoal e não pode ir para o arquivo de respostas do guarda.
var unguarded = []string{"/api/arena/credit", "/api/refresh", "/api/promos/check"}
var unguardedPrefixes = []string{"/api/export/", "/api/tracking/", "/api/shipping/", "/api/admin/", "/api/checkout-draft"}

func guardedWrite(r *http.Request) bool {
	switch r.Method {
	case http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete:
	default:
		return false
	}
	if !strings.HasPrefix(r.URL.Path, "/api/") || slices.Contains(unguarded, r.URL.Path) {
		return false
	}
	for _, p := range unguardedPrefixes {
		if strings.HasPrefix(r.URL.Path, p) {
			return false
		}
	}
	return true
}

// guardWrites confere a senha aqui porque algumas rotas passam livres pelo portão e só
// a conferem por dentro. Sem ela o código não vale nada: nem guarda nem responde.
func (s *Server) guardWrites(next http.Handler) http.Handler {
	s.writes.load(s.WritesPath)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		code := r.Header.Get(writeCodeHeader)
		if code == "" || !guardedWrite(r) || !s.isAdmin(r) {
			next.ServeHTTP(w, r)
			return
		}
		if !creditCode.MatchString(code) {
			writeNotice(http.StatusBadRequest, writeBadCode).send(w)
			return
		}
		attempt, err := strconv.Atoi(r.Header.Get(writeAttemptHeader))
		if err != nil || attempt < 1 {
			attempt = 1
		}
		body, hash, err := holdBody(w, r)
		if err != nil {
			status, message := http.StatusBadRequest, writeCutBody
			if tooBig := (*http.MaxBytesError)(nil); errors.As(err, &tooBig) {
				status, message = http.StatusRequestEntityTooLarge, writeBigBody
			}
			writeNotice(status, message).send(w)
			return
		}
		defer body.Close()
		entry, wait, reply := s.writes.claim(strings.ToLower(code), hash, attempt)
		if wait != nil {
			reply = s.writes.after(r.Context(), strings.ToLower(code), attempt, wait)
		}
		if entry != nil {
			reply = s.runWrite(entry, next, w, r, body)
		}
		reply.send(w)
	})
}

// runWrite não cancela quando o navegador solta a conexão, mas tem tempo máximo.
func (s *Server) runWrite(e *writeEntry, next http.Handler, w http.ResponseWriter, r *http.Request, body io.ReadCloser) *writeReply {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), s.writes.limit())
	defer cancel()
	var reply *writeReply
	defer func() { s.writes.finish(e, reply) }()
	rec := &replyRecorder{ResponseWriter: w, header: http.Header{}}
	r = r.WithContext(ctx)
	r.Body = body
	// O servidor do Go só apaga os temporários do formulário no pedido original, e este é uma cópia.
	defer func() {
		if r.MultipartForm != nil {
			_ = r.MultipartForm.RemoveAll()
		}
	}()
	next.ServeHTTP(rec, r)
	reply = rec.reply()
	return reply
}

type heldFile struct{ *os.File }

func (f heldFile) Close() error {
	return errors.Join(f.File.Close(), os.Remove(f.Name()))
}

// holdBody espera o envio chegar inteiro antes de a gravação começar. Foto grande fica
// num arquivo temporário.
func holdBody(w http.ResponseWriter, r *http.Request) (io.ReadCloser, string, error) {
	limit := int64(writeBodyMax)
	if strings.HasSuffix(r.URL.Path, "/photo") {
		limit = photoUploadMax
	}
	sum := sha256.New()
	fmt.Fprintf(sum, "%s %s?%s\n", r.Method, r.URL.Path, r.URL.RawQuery)
	src := io.TeeReader(http.MaxBytesReader(w, r.Body, limit), sum)
	var head bytes.Buffer
	if _, err := io.CopyN(&head, src, writeBodyMemory); err == io.EOF {
		return io.NopCloser(&head), hex.EncodeToString(sum.Sum(nil)), nil
	} else if err != nil {
		return nil, "", err
	}
	file, err := os.CreateTemp("", "envio-*")
	if err != nil {
		return nil, "", err
	}
	held := heldFile{file}
	if _, err = io.Copy(file, io.MultiReader(&head, src)); err == nil {
		_, err = file.Seek(0, io.SeekStart)
	}
	if err != nil {
		held.Close()
		return nil, "", err
	}
	return held, hex.EncodeToString(sum.Sum(nil)), nil
}
