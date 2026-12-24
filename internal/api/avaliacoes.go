package api

import (
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"opdeals/internal/avaliacoes"
	"opdeals/internal/orders"
)

// Avaliações do site (lote 257). O link /avaliar/[token] só aparece na página do
// pedido, e só quando o pedido foi entregue ou saiu há 7 dias ou mais. Nenhuma
// mensagem sai daqui: nada de WhatsApp, e-mail ou envio automático.
const (
	// avalAfterShipped é quanto tempo depois do envio o pedido pode ser avaliado
	// mesmo sem estar marcado como entregue.
	avalAfterShipped = 7 * 24 * time.Hour
	// avalMaxBody é o tamanho máximo do corpo do envio da avaliação.
	avalMaxBody = 8 << 10

	avalWindow        = draftWindow // a mesma janela da conta por IP (take)
	avalOpensPerIP    = 60          // aberturas do link por IP em cada janela
	avalSendsPerIP    = 10          // envios por IP em cada janela
	avalSendsPerToken = 5           // envios por token em cada janela

	msgAvalDone   = "Você já avaliou este pedido."
	msgAvalToken  = "Este link de avaliação não vale. Confira o endereço na página do seu pedido."
	msgAvalNotYet = "Este pedido ainda não pode ser avaliado."
)

// avalEligible diz se o pedido pode ser avaliado: entregue (a retirada na loja
// conta quando o painel marca entregue), ou enviado há 7 dias ou mais.
// Cancelado, reembolsado, vencido, pendente ou só pago: não.
func avalEligible(o orders.Order, now time.Time) bool {
	switch orders.EffectiveStatus(o, now) {
	case orders.StatusDelivered:
		return true
	case orders.StatusShipped:
		return !o.ShippedAt.IsZero() && !now.Before(o.ShippedAt.Add(avalAfterShipped))
	}
	return false
}

// avalLimits conta tentativas por IP e por token, na memória.
type avalLimits struct {
	mu     sync.Mutex
	now    func() time.Time
	opens  map[string]draftCount
	sends  map[string]draftCount
	tokens map[string]draftCount
}

func (l *avalLimits) clock() time.Time {
	if l.now != nil {
		return l.now()
	}
	return time.Now()
}

func (l *avalLimits) allowOpen(ip string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.init()
	return take(l.opens, ip, l.clock(), avalOpensPerIP)
}

func (l *avalLimits) allowSend(ip, token string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.init()
	now := l.clock()
	return take(l.sends, ip, now, avalSendsPerIP) && take(l.tokens, token, now, avalSendsPerToken)
}

func (l *avalLimits) init() {
	if l.opens == nil {
		l.opens = map[string]draftCount{}
		l.sends = map[string]draftCount{}
		l.tokens = map[string]draftCount{}
	}
	now := l.clock()
	for _, m := range []map[string]draftCount{l.opens, l.sends, l.tokens} {
		for k, c := range m {
			if now.Sub(c.start) >= avalWindow {
				delete(m, k)
			}
		}
	}
}

func (s *Server) avaliacoesRoutes(mux *http.ServeMux) {
	// Site: abrir e enviar pelo token (o servidor do site chama, com o token da vitrine).
	mux.HandleFunc("GET /api/storefront/avaliar/{token}", s.handleAvalOpen)
	mux.HandleFunc("POST /api/storefront/avaliar/{token}", s.handleAvalSubmit)
	// Site: o que é público (nota da loja, as mais recentes, nota de um produto).
	mux.HandleFunc("GET /api/storefront/avaliacoes", s.handleAvalPublic)
	mux.HandleFunc("GET /api/storefront/avaliacoes/produto", s.handleAvalProduct)
	// Painel.
	mux.HandleFunc("GET /api/avaliacoes", s.adminOnly(s.handleAvalList))
	mux.HandleFunc("GET /api/avaliacoes/pendentes", s.adminOnly(s.handleAvalPending))
	mux.HandleFunc("POST /api/avaliacoes/vistas", s.adminOnly(s.handleAvalSeen))
	mux.HandleFunc("POST /api/avaliacoes/{order}/resposta", s.adminOnly(s.handleAvalReply))
	mux.HandleFunc("POST /api/avaliacoes/{order}/ocultar", s.adminOnly(s.handleAvalHide))
	mux.HandleFunc("POST /api/avaliacoes/{order}/mostrar", s.adminOnly(s.handleAvalShow))
}

// avalPath é o campo da página do pedido: o caminho do link quando o pedido pode
// ser avaliado e ainda não foi. done diz se já foi avaliado.
func (s *Server) avalPath(o orders.Order, now time.Time) (path string, done bool) {
	if s.Avaliacoes == nil || !avalEligible(o, now) {
		return "", false
	}
	token, done, err := s.Avaliacoes.TokenFor(o.ID, o.Number, now)
	if err != nil {
		log.Printf("avaliacoes: link do pedido #%d: %v", o.Number, err)
		return "", false
	}
	if done {
		return "", true
	}
	return "/avaliar/" + token, false
}

// avalItem é um item do pedido no formulário: nome, tipo e foto. Nada do comprador.
type avalItem struct {
	Line     int    `json:"linha"`
	Name     string `json:"nome"`
	Meta     string `json:"meta,omitempty"`
	Kind     string `json:"tipo,omitempty"`
	Qty      int    `json:"qtd"`
	ImageURL string `json:"imagem,omitempty"`
}

type avalForm struct {
	OrderNumber int        `json:"pedido"`
	Items       []avalItem `json:"itens"`
	// DisplayName e City são como a avaliação vai aparecer no site, para o
	// formulário avisar antes de enviar.
	DisplayName string `json:"nomeExibido"`
	City        string `json:"cidade,omitempty"`
}

func avalFail(w http.ResponseWriter, status int, code, message string) {
	body := map[string]any{"error": code}
	if message != "" {
		body["message"] = message
	}
	writeError(w, status, body)
}

// avalOrder acha o pedido do token e confere se ele ainda pode ser avaliado.
// Responde o erro e devolve ok falso quando não.
func (s *Server) avalOrder(w http.ResponseWriter, token string, now time.Time) (avaliacoes.Entry, orders.Order, bool) {
	entry, err := s.Avaliacoes.ByToken(token)
	if errors.Is(err, avaliacoes.ErrToken) {
		avalFail(w, http.StatusNotFound, "token_invalido", msgAvalToken)
		return entry, orders.Order{}, false
	}
	if err != nil {
		avalFail(w, http.StatusInternalServerError, "falha_interna", "")
		return entry, orders.Order{}, false
	}
	if entry.Review != nil {
		avalFail(w, http.StatusConflict, "ja_avaliado", msgAvalDone)
		return entry, orders.Order{}, false
	}
	o, err := s.Checkout.Orders.Get(entry.OrderID)
	if errors.Is(err, orders.ErrNotFound) {
		avalFail(w, http.StatusNotFound, "token_invalido", msgAvalToken)
		return entry, o, false
	}
	if err != nil {
		avalFail(w, http.StatusInternalServerError, "falha_interna", "")
		return entry, o, false
	}
	if !avalEligible(o, now) {
		avalFail(w, http.StatusForbidden, "pedido_nao_entregue", msgAvalNotYet)
		return entry, o, false
	}
	return entry, o, true
}

func (s *Server) handleAvalOpen(w http.ResponseWriter, r *http.Request) {
	noStore(w)
	if !s.requireStorefront(w, r) {
		return
	}
	if !s.avalLimits.allowOpen(draftIP(r)) {
		logIPLimit(r, "avaliacao")
		avalFail(w, http.StatusTooManyRequests, "muitas_tentativas", "")
		return
	}
	_, o, ok := s.avalOrder(w, r.PathValue("token"), time.Now())
	if !ok {
		return
	}
	art := s.listingArt()
	base := publicBase(r)
	form := avalForm{
		OrderNumber: o.Number,
		Items:       make([]avalItem, 0, len(o.Lines)),
		DisplayName: avaliacoes.DisplayName(o.Buyer.Name),
		City:        avaliacoes.CityLabel(o.Address.City, o.Address.State),
	}
	for i, l := range o.Lines {
		img := storefrontImage(orderLineImage(l, art))
		if strings.HasPrefix(img, itemPhotosPath) {
			img = base + img
		}
		form.Items = append(form.Items, avalItem{Line: i, Name: l.Name, Meta: publicMeta(l), Kind: l.Kind, Qty: l.Qty, ImageURL: img})
	}
	writeJSON(w, form)
}

type avalInput struct {
	Stars   int    `json:"nota"`
	Comment string `json:"comentario"`
	Items   []struct {
		Line  int `json:"linha"`
		Stars int `json:"nota"`
	} `json:"itens"`
}

func (s *Server) handleAvalSubmit(w http.ResponseWriter, r *http.Request) {
	noStore(w)
	if !s.requireStorefront(w, r) {
		return
	}
	token := r.PathValue("token")
	if !s.avalLimits.allowSend(draftIP(r), token) {
		logIPLimit(r, "avaliacao")
		avalFail(w, http.StatusTooManyRequests, "muitas_tentativas", "")
		return
	}
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, avalMaxBody))
	if err != nil {
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) {
			avalFail(w, http.StatusRequestEntityTooLarge, "corpo_grande", "")
			return
		}
		avalFail(w, http.StatusBadRequest, "corpo_invalido", "")
		return
	}
	var in avalInput
	if json.Unmarshal(data, &in) != nil {
		avalFail(w, http.StatusBadRequest, "corpo_invalido", "")
		return
	}
	now := time.Now()
	_, o, ok := s.avalOrder(w, token, now)
	if !ok {
		return
	}
	review, code, message := buildAval(in, o, now)
	if code != "" {
		avalFail(w, http.StatusBadRequest, code, message)
		return
	}
	if _, err := s.Avaliacoes.Submit(token, review); err != nil {
		switch {
		case errors.Is(err, avaliacoes.ErrDone):
			avalFail(w, http.StatusConflict, "ja_avaliado", msgAvalDone)
		case errors.Is(err, avaliacoes.ErrToken):
			avalFail(w, http.StatusNotFound, "token_invalido", msgAvalToken)
		default:
			avalFail(w, http.StatusInternalServerError, "falha_interna", "")
		}
		return
	}
	writeError(w, http.StatusCreated, map[string]any{"ok": true})
}

// buildAval confere o que o cliente mandou e monta a avaliação. code vazio: ok.
func buildAval(in avalInput, o orders.Order, now time.Time) (avaliacoes.Review, string, string) {
	if in.Stars < 1 || in.Stars > 5 {
		return avaliacoes.Review{}, "nota_invalida", "Escolha de 1 a 5 estrelas."
	}
	comment, err := avaliacoes.CleanComment(in.Comment)
	if errors.Is(err, avaliacoes.ErrComment) {
		return avaliacoes.Review{}, "comentario_longo", "O comentário pode ter até 1.000 letras."
	}
	if errors.Is(err, avaliacoes.ErrLink) {
		return avaliacoes.Review{}, "comentario_com_link", "O comentário não pode ter link."
	}
	out := avaliacoes.Review{
		Stars:       in.Stars,
		Comment:     comment,
		DisplayName: avaliacoes.DisplayName(o.Buyer.Name),
		City:        avaliacoes.CityLabel(o.Address.City, o.Address.State),
		At:          now,
	}
	seen := map[int]bool{}
	for _, it := range in.Items {
		if it.Stars == 0 {
			continue // item sem nota: a nota por item é opcional
		}
		if it.Line < 0 || it.Line >= len(o.Lines) || seen[it.Line] || it.Stars < 1 || it.Stars > 5 {
			return avaliacoes.Review{}, "item_invalido", "A nota de um item não vale."
		}
		seen[it.Line] = true
		l := o.Lines[it.Line]
		out.Items = append(out.Items, avaliacoes.ItemStars{Line: it.Line, SKU: l.SKU, StockSKU: l.StockSKU, Name: l.Name, Stars: it.Stars})
	}
	return out, "", ""
}

// avalPublic é uma avaliação como o site mostra: sem pedido, token ou motivo.
type avalPublic struct {
	Stars       int               `json:"nota"`
	Comment     string            `json:"comentario,omitempty"`
	DisplayName string            `json:"nomeExibido"`
	City        string            `json:"cidade,omitempty"`
	At          time.Time         `json:"em"`
	Reply       *avaliacoes.Reply `json:"resposta,omitempty"`
}

func toAvalPublic(e avaliacoes.Entry) avalPublic {
	rv := e.Review
	return avalPublic{Stars: rv.Stars, Comment: rv.Comment, DisplayName: rv.DisplayName, City: rv.City, At: rv.At, Reply: rv.Reply}
}

type avalSummary struct {
	Average float64      `json:"media"`
	Count   int          `json:"total"`
	Latest  []avalPublic `json:"recentes"`
}

// handleAvalPublic é a nota da loja: média, total e as 5 mais recentes visíveis.
// Sem avaliação: total 0 e lista vazia, e o site não mostra o bloco.
func (s *Server) handleAvalPublic(w http.ResponseWriter, r *http.Request) {
	all, err := s.Avaliacoes.Reviewed()
	if err != nil {
		avalFail(w, http.StatusInternalServerError, "falha_interna", "")
		return
	}
	sum := avaliacoes.StoreSummary(all)
	out := avalSummary{Average: sum.Average, Count: sum.Count, Latest: make([]avalPublic, 0, len(sum.Latest))}
	for _, e := range sum.Latest {
		out.Latest = append(out.Latest, toAvalPublic(e))
	}
	w.Header().Set("Cache-Control", "public, max-age=60")
	writeJSON(w, out)
}

type avalProductReview struct {
	Stars       int       `json:"nota"`
	DisplayName string    `json:"nomeExibido"`
	At          time.Time `json:"em"`
}

type avalProduct struct {
	SKU     string              `json:"sku"`
	Average float64             `json:"media"`
	Count   int                 `json:"total"`
	Latest  []avalProductReview `json:"recentes"`
}

// handleAvalProduct é a nota de um produto (?sku=), só com as notas dadas a ele.
func (s *Server) handleAvalProduct(w http.ResponseWriter, r *http.Request) {
	sku := strings.TrimSpace(r.URL.Query().Get("sku"))
	if sku == "" || len(sku) > 300 {
		avalFail(w, http.StatusBadRequest, "sku_invalido", "")
		return
	}
	all, err := s.Avaliacoes.Reviewed()
	if err != nil {
		avalFail(w, http.StatusInternalServerError, "falha_interna", "")
		return
	}
	p := avaliacoes.ForProduct(all, sku)
	out := avalProduct{SKU: sku, Average: p.Average, Count: p.Count, Latest: []avalProductReview{}}
	for _, ps := range p.Ratings {
		if len(out.Latest) == avaliacoes.LatestPublic {
			break
		}
		out.Latest = append(out.Latest, avalProductReview{Stars: ps.Stars, DisplayName: ps.Entry.Review.DisplayName, At: ps.Entry.Review.At})
	}
	w.Header().Set("Cache-Control", "public, max-age=60")
	writeJSON(w, out)
}

// avalAdmin é a avaliação na tela do painel.
type avalAdmin struct {
	OrderID     string                 `json:"orderId"`
	OrderNumber int                    `json:"orderNumber"`
	Stars       int                    `json:"stars"`
	Comment     string                 `json:"comment,omitempty"`
	Items       []avaliacoes.ItemStars `json:"items,omitempty"`
	DisplayName string                 `json:"displayName"`
	City        string                 `json:"city,omitempty"`
	At          time.Time              `json:"at"`
	Reply       *avaliacoes.Reply      `json:"reply,omitempty"`
	Hidden      *avaliacoes.Hidden     `json:"hidden,omitempty"`
	Seen        bool                   `json:"seen"`
}

func toAvalAdmin(e avaliacoes.Entry) avalAdmin {
	rv := e.Review
	return avalAdmin{
		OrderID: e.OrderID, OrderNumber: e.OrderNumber, Stars: rv.Stars, Comment: rv.Comment, Items: rv.Items,
		DisplayName: rv.DisplayName, City: rv.City, At: rv.At, Reply: rv.Reply, Hidden: rv.Hidden, Seen: !rv.SeenAt.IsZero(),
	}
}

type avalAdminList struct {
	Reviews   []avalAdmin `json:"reviews"`
	Average   float64     `json:"average"`
	Count     int         `json:"count"`
	LowUnseen int         `json:"lowUnseen"`
}

// handleAvalList lista as avaliações, da mais nova para a mais velha. ?stars=N filtra.
func (s *Server) handleAvalList(w http.ResponseWriter, r *http.Request) {
	all, err := s.Avaliacoes.Reviewed()
	if err != nil {
		avalFail(w, http.StatusInternalServerError, "falha_interna", "")
		return
	}
	stars, _ := strconv.Atoi(r.URL.Query().Get("stars"))
	sum := avaliacoes.StoreSummary(all)
	out := avalAdminList{Reviews: []avalAdmin{}, Average: sum.Average, Count: sum.Count}
	for _, e := range all {
		if e.Review.Stars <= avaliacoes.LowStars && e.Review.SeenAt.IsZero() {
			out.LowUnseen++
		}
		if stars >= 1 && stars <= 5 && e.Review.Stars != stars {
			continue
		}
		out.Reviews = append(out.Reviews, toAvalAdmin(e))
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, out)
}

func (s *Server) handleAvalPending(w http.ResponseWriter, r *http.Request) {
	n, err := s.Avaliacoes.LowUnseen()
	if err != nil {
		avalFail(w, http.StatusInternalServerError, "falha_interna", "")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, map[string]int{"lowUnseen": n})
}

func (s *Server) handleAvalSeen(w http.ResponseWriter, r *http.Request) {
	n, err := s.Avaliacoes.MarkSeen(time.Now())
	if err != nil {
		avalFail(w, http.StatusInternalServerError, "falha_interna", "")
		return
	}
	writeJSON(w, map[string]int{"marked": n})
}

func avalReadJSON(w http.ResponseWriter, r *http.Request, v any) bool {
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, avalMaxBody))
	if err != nil || json.Unmarshal(data, v) != nil {
		avalFail(w, http.StatusBadRequest, "corpo_invalido", "")
		return false
	}
	return true
}

func (s *Server) avalChanged(w http.ResponseWriter, e avaliacoes.Entry, err error) {
	switch {
	case err == nil:
		writeJSON(w, toAvalAdmin(e))
	case errors.Is(err, avaliacoes.ErrNotFound):
		avalFail(w, http.StatusNotFound, "nao_encontrada", "Avaliação não encontrada.")
	case errors.Is(err, avaliacoes.ErrReason):
		avalFail(w, http.StatusBadRequest, "motivo_invalido", "Ocultar só por spam ou ofensa. Nota baixa não é motivo.")
	case errors.Is(err, avaliacoes.ErrReply):
		avalFail(w, http.StatusBadRequest, "resposta_longa", "A resposta pode ter até 1.000 letras.")
	default:
		avalFail(w, http.StatusInternalServerError, "falha_interna", "")
	}
}

func (s *Server) handleAvalReply(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Text string `json:"text"`
	}
	if !avalReadJSON(w, r, &in) {
		return
	}
	e, err := s.Avaliacoes.SetReply(r.PathValue("order"), in.Text, time.Now())
	s.avalChanged(w, e, err)
}

func (s *Server) handleAvalHide(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Reason string `json:"reason"`
	}
	if !avalReadJSON(w, r, &in) {
		return
	}
	e, err := s.Avaliacoes.Hide(r.PathValue("order"), in.Reason, time.Now())
	s.avalChanged(w, e, err)
}

func (s *Server) handleAvalShow(w http.ResponseWriter, r *http.Request) {
	e, err := s.Avaliacoes.Show(r.PathValue("order"))
	s.avalChanged(w, e, err)
}
