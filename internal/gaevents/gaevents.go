// Package gaevents monta as compras e os reembolsos do site no formato do
// Measurement Protocol do GA4. O painel monta (GET /api/ga/events) e o
// publicar-mcp no Mac envia, como já faz com o Meta.
//
// A compra do navegador (página do pedido) continua saindo como antes. O GA
// conta uma vez a compra com o mesmo transaction_id, então a do servidor só
// soma quando a do navegador não saiu: Pix pago no app do banco sem voltar ao
// site, aba fechada, bloqueador. Nenhum dado de cliente vai ao GA: só o id do
// cookie _ga, o id do pedido e os itens.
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
}

type Event struct {
	Name   string `json:"name"`
	Params Params `json:"params"`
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
