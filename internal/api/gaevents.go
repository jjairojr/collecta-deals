package api

import (
	"net/http"
	"strconv"
	"strings"
	"time"

	"opdeals/internal/gaevents"
	"opdeals/internal/orders"
)

// Compras e reembolsos do site para o GA4 pelo servidor (Measurement Protocol).
// Antes a compra só ia ao GA pelo navegador de quem pagou, na página do pedido:
// Pix pago no app do banco sem voltar ao site, aba fechada ou bloqueador e a
// compra sumia do GA (pedidos 110 e 114). E o reembolso nunca ia: o pedido 113,
// reembolsado em 40 segundos, ficou como compra de R$ 1.378,85.

func (s *Server) registerGARoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/ga/events", s.adminOnly(s.handleGAEvents))
}

type gaSkipped struct {
	// Pedido sem o cookie _ga: feito antes deste envio, num navegador que bloqueia
	// o GA ou num navegador da equipe (?nao-medir=1). Fica só com o navegador.
	SiteSemGA int `json:"site_sem_ga"`
}

type gaEventsResponse struct {
	Hits    []gaevents.Hit `json:"hits"`
	Skipped gaSkipped      `json:"skipped"`
}

// refundedAt é a hora do reembolso. O pedido não grava essa hora; a última
// mudança do pedido reembolsado é a melhor aproximação.
func refundedAt(o orders.Order) time.Time { return o.UpdatedAt }

func gaItems(o orders.Order) []gaevents.Item {
	items := make([]gaevents.Item, 0, len(o.Lines))
	for _, l := range o.Lines {
		// Os mesmos campos da compra do navegador (trackPurchase), para o GA ver a mesma compra.
		// G1434: o item_id é o slug, como no view_item. Pedido de antes, sem slug, segue
		// com o nome.
		id := l.Slug
		if id == "" {
			id = l.Name
		}
		items = append(items, gaevents.Item{ItemID: id, ItemName: l.Name, ItemCategory2: l.Kind, ItemVariant: l.Meta, Price: l.UnitBRL, Quantity: l.Qty})
	}
	return items
}

// gaCoupon são os códigos do pedido, na ordem da página do pedido (indicação, depois o
// promocional), separados por vírgula (G1445). Sem código, vazio.
func gaCoupon(o orders.Order) string {
	codes := codesOf(o.Coupons)
	if o.Promo != nil {
		codes = append(codes, o.Promo.Code)
	}
	return strings.Join(codes, ",")
}

// gaCampaign é a origem da visita no formato do campaign_details, ou nil sem
// origem. Com utm_source, vão os utm. Sem utm e vinda de outro site, vai como o GA
// faz no navegador: o domínio como fonte e "referral" como meio. fbclid e gclid
// ficam só no painel: o GA não usa pelo Measurement Protocol.
func gaCampaign(o *orders.Origin) *gaevents.Campaign {
	switch {
	case o == nil:
		return nil
	case o.UTMSource != "":
		return &gaevents.Campaign{Source: o.UTMSource, Medium: o.UTMMedium, Campaign: o.UTMCampaign, Term: o.UTMTerm, Content: o.UTMContent}
	case o.Referrer != "":
		return &gaevents.Campaign{Source: o.Referrer, Medium: "referral"}
	}
	return nil
}

// gaHits devolve as compras pagas e os reembolsos do site dos últimos dias, os
// que o GA ainda aceita (até 71 horas).
func gaHits(all []orders.Order, now time.Time) ([]gaevents.Hit, gaSkipped) {
	var hits []gaevents.Hit
	var skipped gaSkipped
	since := now.Add(-gaevents.MaxAge)
	for _, o := range all {
		paid := paidSale(o)
		refunded := o.Status == orders.StatusRefunded && !o.PaidAt.IsZero() && o.VaultShip == nil
		if !paid && !refunded {
			continue
		}
		recent := !o.PaidAt.Before(since)
		refundRecent := refunded && !refundedAt(o).Before(since)
		if !recent && !refundRecent {
			continue
		}
		if o.Ads == nil || o.Ads.GAClientID == "" {
			skipped.SiteSemGA++
			continue
		}
		params := gaevents.Params{
			TransactionID: o.ID, Currency: gaevents.Currency,
			Value: round2(o.Totals.TotalBRL), Shipping: round2(o.Totals.ShippingBRL),
			Items: gaItems(o), EngagementTimeMsec: 1,
		}
		// A compra conta mesmo se depois for reembolsada: o reembolso tira o valor.
		if recent {
			p := params
			p.Coupon = gaCoupon(o)
			if sid, err := strconv.ParseInt(o.Ads.GASessionID, 10, 64); err == nil && sid > 0 &&
				o.PaidAt.Sub(time.Unix(sid, 0)) < gaevents.SessionWindow {
				p.SessionID = o.Ads.GASessionID
			}
			events := []gaevents.Event{{Name: gaevents.Purchase, Params: p}}
			// A origem da visita vai antes da compra, na mesma hora: o GA aplica o
			// campaign_details aos eventos com hora igual ou depois da dele.
			if c := gaCampaign(o.Origin); c != nil {
				events = append([]gaevents.Event{{Name: gaevents.CampaignDetails, Campaign: c}}, events...)
			}
			hits = append(hits, gaevents.Hit{Key: "ga-purchase-" + o.ID, At: o.PaidAt, Body: gaevents.Body{
				ClientID: o.Ads.GAClientID, TimestampMicros: o.PaidAt.UnixMicro(),
				Events: events,
			}})
		}
		if refundRecent {
			at := refundedAt(o)
			if at.Before(o.PaidAt) {
				at = o.PaidAt
			}
			hits = append(hits, gaevents.Hit{Key: "ga-refund-" + o.ID, At: at, Body: gaevents.Body{
				ClientID: o.Ads.GAClientID, TimestampMicros: at.UnixMicro(),
				Events: []gaevents.Event{{Name: gaevents.Refund, Params: params}},
			}})
		}
	}
	return hits, skipped
}

// handleGAEvents devolve as compras e os reembolsos do site que o GA ainda aceita,
// no formato do Measurement Protocol. Só leitura; quem envia é o publicar-mcp.
func (s *Server) handleGAEvents(w http.ResponseWriter, _ *http.Request) {
	resp := gaEventsResponse{Hits: []gaevents.Hit{}}
	if s.Checkout.Orders != nil {
		all, err := s.Checkout.Orders.List()
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		hits, skipped := gaHits(all, time.Now())
		resp.Skipped = skipped
		if hits != nil {
			resp.Hits = hits
		}
	}
	writeJSON(w, resp)
}
