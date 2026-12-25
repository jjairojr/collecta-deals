package api

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"
)

// Rascunho do checkout (lote 159, G512). Dentro do app do Instagram o cartão não
// funciona, então o site grava aqui o que a pessoa já preencheu e abre o navegador
// de fora com um código no link. Lá, o site troca o código pelos dados, uma vez só.
//
// O link leva só o código: aleatório (256 bits), de uso único, vale 30 minutos.
// Os dados ficam só na memória, nunca em arquivo nem no log. O servidor guarda o
// objeto como o site mandou, sem ler os campos, e apaga na troca ou no vencimento.
const (
	draftTTL          = 30 * time.Minute
	draftMaxBytes     = 16 << 10 // o corpo inteiro do pedido de gravar
	draftMaxLive      = 1000     // rascunhos vivos ao mesmo tempo, no máximo
	draftWindow       = 10 * time.Minute
	draftSavesPerIP   = 10 // gravações por IP em cada janela
	draftRedeemsPerIP = 20 // trocas por IP em cada janela
	draftMaxIPs       = 10000
	draftCodeBytes    = 32
	draftCodeLen      = 43 // base64url sem "=" de 32 bytes
	draftBuyerIP      = "X-Buyer-IP"
)

type draftEntry struct {
	body    json.RawMessage
	expires time.Time
}

type draftCount struct {
	start time.Time
	n     int
}

// draftStore guarda os rascunhos pela soma SHA-256 do código, então nem a memória
// tem o código em si. O valor zero já funciona.
type draftStore struct {
	mu      sync.Mutex
	now     func() time.Time // troca o relógio nos testes
	items   map[string]draftEntry
	saves   map[string]draftCount
	redeems map[string]draftCount
}

var (
	errDraftFull    = errors.New("rascunhos cheios")
	errDraftLimited = errors.New("limite por IP")
)

func (d *draftStore) clock() time.Time {
	if d.now != nil {
		return d.now()
	}
	return time.Now()
}

func draftKey(code string) string {
	sum := sha256.Sum256([]byte(code))
	return string(sum[:])
}

// sweep tira o que venceu. Chamado com o trava fechado; são no máximo 1000 itens.
func (d *draftStore) sweep(now time.Time) {
	for k, e := range d.items {
		if !now.Before(e.expires) {
			delete(d.items, k)
		}
	}
	for _, m := range []map[string]draftCount{d.saves, d.redeems} {
		for ip, c := range m {
			if now.Sub(c.start) >= draftWindow {
				delete(m, ip)
			}
		}
	}
}

// take conta mais um pedido do IP na janela e diz se ainda cabe.
func take(m map[string]draftCount, ip string, now time.Time, most int) bool {
	c, ok := m[ip]
	if !ok || now.Sub(c.start) >= draftWindow {
		if !ok && len(m) >= draftMaxIPs {
			return false
		}
		c = draftCount{start: now}
	}
	if c.n >= most {
		return false
	}
	c.n++
	m[ip] = c
	return true
}

func (d *draftStore) allow(ip string, redeem bool) bool {
	d.mu.Lock()
	defer d.mu.Unlock()
	now := d.clock()
	d.sweep(now)
	if d.saves == nil {
		d.saves = map[string]draftCount{}
		d.redeems = map[string]draftCount{}
	}
	if redeem {
		return take(d.redeems, ip, now, draftRedeemsPerIP)
	}
	return take(d.saves, ip, now, draftSavesPerIP)
}

func (d *draftStore) save(body json.RawMessage) (string, error) {
	raw := make([]byte, draftCodeBytes)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	code := base64.RawURLEncoding.EncodeToString(raw)
	d.mu.Lock()
	defer d.mu.Unlock()
	now := d.clock()
	d.sweep(now)
	if d.items == nil {
		d.items = map[string]draftEntry{}
	}
	if len(d.items) >= draftMaxLive {
		return "", errDraftFull
	}
	d.items[draftKey(code)] = draftEntry{body: body, expires: now.Add(draftTTL)}
	return code, nil
}

// redeem devolve o rascunho e o apaga. Vencido, usado ou inválido dão o mesmo "não".
func (d *draftStore) redeem(code string) (json.RawMessage, bool) {
	if !validDraftCode(code) {
		return nil, false
	}
	key := draftKey(code)
	d.mu.Lock()
	defer d.mu.Unlock()
	e, ok := d.items[key]
	if !ok {
		return nil, false
	}
	delete(d.items, key)
	if !d.clock().Before(e.expires) {
		return nil, false
	}
	return e.body, true
}

func validDraftCode(code string) bool {
	if len(code) != draftCodeLen {
		return false
	}
	for _, c := range code {
		if !(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '-' || c == '_') {
			return false
		}
	}
	return true
}

// draftIP é o IP do comprador que o servidor do site manda; sem ele, o de quem chama.
// Só o servidor do site chega aqui (as rotas pedem o token da vitrine).
func draftIP(r *http.Request) string {
	ip, _ := draftIPFrom(r)
	return ip
}

// Origem do IP da conta por IP, para o log do 429 (G1027).
const (
	ipFromBuyer  = "X-Buyer-IP"
	ipFromCaller = "RemoteAddr"
)

// draftIPFrom devolve o IP da conta e de onde ele veio. O X-Buyer-IP vale só se for
// um IP puro: com porta, zona (fe80::1%eth0), colchetes ou lista, cai no de quem chama.
func draftIPFrom(r *http.Request) (ip, from string) {
	if ip := net.ParseIP(strings.TrimSpace(r.Header.Get(draftBuyerIP))); ip != nil {
		return ip.String(), ipFromBuyer
	}
	if host, _, err := net.SplitHostPort(r.RemoteAddr); err == nil {
		return host, ipFromCaller
	}
	return r.RemoteAddr, ipFromCaller
}

// logIPLimit registra um 429 da conta por IP com só a rota e a origem do IP.
// Nunca o IP, o código, o token nem o corpo (G1027). Se a origem for RemoteAddr no
// ar, a conta está dividida entre compradores.
func logIPLimit(r *http.Request, route string) {
	_, from := draftIPFrom(r)
	log.Printf("429 do limite: rota=%s ip_de=%s", route, from)
}

func noStore(w http.ResponseWriter) {
	w.Header().Set("Cache-Control", "no-store")
}

// draftReply responde com o status e o JSON; o mesmo formato do writeError.
func draftReply(w http.ResponseWriter, status int, body map[string]any) {
	writeError(w, status, body)
}

// handleDraftSave grava o rascunho e devolve o código. Do pedido, nada vai ao log;
// no 429, só a rota e a origem do IP (logIPLimit).
func (s *Server) handleDraftSave(w http.ResponseWriter, r *http.Request) {
	noStore(w)
	if !s.requireStorefront(w, r) {
		return
	}
	if !s.drafts.allow(draftIP(r), false) {
		logIPLimit(r, "rascunho")
		writeError(w, http.StatusTooManyRequests, map[string]any{"error": "muitos_rascunhos"})
		return
	}
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, draftMaxBytes))
	if err != nil {
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) {
			writeError(w, http.StatusRequestEntityTooLarge, map[string]any{"error": "rascunho_grande"})
			return
		}
		writeError(w, http.StatusBadRequest, map[string]any{"error": "rascunho_invalido"})
		return
	}
	var in struct {
		Draft json.RawMessage `json:"draft"`
	}
	if json.Unmarshal(data, &in) != nil || !jsonObject(in.Draft) {
		writeError(w, http.StatusBadRequest, map[string]any{"error": "rascunho_invalido"})
		return
	}
	var compact bytes.Buffer
	if json.Compact(&compact, in.Draft) != nil {
		writeError(w, http.StatusBadRequest, map[string]any{"error": "rascunho_invalido"})
		return
	}
	code, err := s.drafts.save(compact.Bytes())
	if errors.Is(err, errDraftFull) {
		writeError(w, http.StatusServiceUnavailable, map[string]any{"error": "rascunhos_cheios"})
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, map[string]any{"error": "falha_interna"})
		return
	}
	draftReply(w, http.StatusCreated, map[string]any{"code": code, "expiresInSec": int(draftTTL / time.Second)})
}

// handleDraftRedeem troca o código pelo rascunho e o apaga. O código vem no corpo,
// não na URL, para não cair em log de acesso de ninguém.
func (s *Server) handleDraftRedeem(w http.ResponseWriter, r *http.Request) {
	noStore(w)
	if !s.requireStorefront(w, r) {
		return
	}
	if !s.drafts.allow(draftIP(r), true) {
		logIPLimit(r, "troca")
		writeError(w, http.StatusTooManyRequests, map[string]any{"error": "muitas_tentativas"})
		return
	}
	var in struct {
		Code string `json:"code"`
	}
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<10))
	if err == nil {
		_ = json.Unmarshal(data, &in)
	}
	body, ok := s.drafts.redeem(in.Code)
	if !ok {
		writeError(w, http.StatusNotFound, map[string]any{"error": "nao_encontrado"})
		return
	}
	draftReply(w, http.StatusOK, map[string]any{"draft": body})
}

func jsonObject(raw json.RawMessage) bool {
	t := bytes.TrimSpace(raw)
	return len(t) > 0 && t[0] == '{' && json.Valid(t)
}
