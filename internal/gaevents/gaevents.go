// Package gaevents monta as compras e os reembolsos do site no formato do
// Measurement Protocol do GA4. O painel monta (GET /api/ga/events) e o
// publicar-mcp no Mac envia, como já faz com o Meta.
//
// A compra do navegador (página do pedido) continua saindo como antes. O GA
// conta uma vez a compra com o mesmo transaction_id, então a do servidor só
// soma quando a do navegador não saiu: Pix pago no app do banco sem voltar ao
// site, aba fechada, bloqueador. Nenhum dado de cliente vai ao GA: só o id do
// cookie _ga, o id do pedido, os itens e a origem da visita (utm ou domínio).
package gaevents

import (
	"encoding/json"
	"time"
)

const (
	Currency = "BRL"
	// MaxAge é até onde o GA aceita evento com data no passado (72 horas). Fica uma
	// hora de folga para o caminho até o GA.
	MaxAge = 71 * time.Hour
	// SessionWindow: a compra só junta à visita do navegador se chegar em até 24
	// horas do começo dela. Depois disso vai sem session_id.
	SessionWindow = 23 * time.Hour

	Purchase = "purchase"
	Refund   = "refund"
	// CampaignDetails leva a origem da visita (utm) junto da compra. O GA aplica
	// aos eventos com hora igual ou depois da dele, e não mostra o evento em si.
	CampaignDetails = "campaign_details"
)

type Item struct {
	ItemID        string  `json:"item_id"`
	ItemName      string  `json:"item_name"`
	ItemCategory2 string  `json:"item_category2,omitempty"`
	ItemVariant   string  `json:"item_variant,omitempty"`
	Price         float64 `json:"price"`
	Quantity      int     `json:"quantity"`
}

type Params struct {
	TransactionID      string  `json:"transaction_id"`
	Currency           string  `json:"currency"`
	Value              float64 `json:"value"`
	Shipping           float64 `json:"shipping,omitempty"`
	Items              []Item  `json:"items,omitempty"`
	SessionID          string  `json:"session_id,omitempty"`
	EngagementTimeMsec int     `json:"engagement_time_msec,omitempty"`
	// Coupon são os códigos usados no pedido, separados por vírgula (G1445).
	Coupon string `json:"coupon,omitempty"`
}

// Campaign são os parâmetros do campaign_details, com os nomes do Measurement Protocol.
type Campaign struct {
	Source   string `json:"source,omitempty"`
	Medium   string `json:"medium,omitempty"`
	Campaign string `json:"campaign,omitempty"`
	Term     string `json:"term,omitempty"`
	Content  string `json:"content,omitempty"`
}

// Event é um evento do envio. A compra e o reembolso usam Params; o
// campaign_details usa Campaign. No JSON os dois saem em "params".
type Event struct {
	Name     string
	Params   Params
	Campaign *Campaign
}

type eventJSON struct {
	Name   string          `json:"name"`
	Params json.RawMessage `json:"params"`
}

func (e Event) MarshalJSON() ([]byte, error) {
	var params any = e.Params
	if e.Name == CampaignDetails {
		c := Campaign{}
		if e.Campaign != nil {
			c = *e.Campaign
		}
		params = c
	}
	raw, err := json.Marshal(params)
	if err != nil {
		return nil, err
	}
	return json.Marshal(eventJSON{Name: e.Name, Params: raw})
}

func (e *Event) UnmarshalJSON(b []byte) error {
	var in eventJSON
	if err := json.Unmarshal(b, &in); err != nil {
		return err
	}
	*e = Event{Name: in.Name}
	if len(in.Params) == 0 {
		return nil
	}
	if in.Name == CampaignDetails {
		e.Campaign = &Campaign{}
		return json.Unmarshal(in.Params, e.Campaign)
	}
	return json.Unmarshal(in.Params, &e.Params)
}

// Body é o corpo de um envio ao /mp/collect.
type Body struct {
	ClientID        string  `json:"client_id"`
	TimestampMicros int64   `json:"timestamp_micros"`
	Events          []Event `json:"events"`
}

// Hit é um envio, com a chave que o publicar-mcp guarda para não mandar duas vezes.
type Hit struct {
	Key  string    `json:"key"`
	At   time.Time `json:"at"`
	Body Body      `json:"body"`
}

// Payload é o JSON do envio.
func (h Hit) Payload() ([]byte, error) { return json.Marshal(h.Body) }
