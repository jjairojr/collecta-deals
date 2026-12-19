package orders

import (
	"slices"
	"time"
)

// Return é uma devolução ao estoque de parte de uma linha do pedido.
type Return struct {
	ID    string    `json:"id"`
	At    time.Time `json:"at"`
	Units int       `json:"units"` // unidades soltas, como no estoque
	// Live: o pedido seguiu valendo sem estas unidades. Se for reembolsado e voltar a
	// pago, elas não são vendidas outra vez.
	Live bool `json:"live,omitempty"`
	// Shipped: o item já tinha ido para o cliente.
	Shipped bool         `json:"shipped,omitempty"`
	Parts   []ReturnPart `json:"parts"`
}

// ReturnPart é o que desfazer precisa para refazer a venda como era.
type ReturnPart struct {
	SaleID   string  `json:"saleID"`
	LotID    string  `json:"lotID"`
	Units    int     `json:"units"`
	PriceBRL float64 `json:"priceBRL"`
	SellDate string  `json:"sellDate"`
	Buyer    string  `json:"buyer"`
}

// NewReturn abre a devolução de um pedido que está em status.
func NewReturn(status Status, now time.Time) Return {
	return Return{
		ID:      newID(),
		At:      now,
		Live:    status.Live(),
		Shipped: status == StatusShipped || status == StatusDelivered,
	}
}

// Live diz se o pedido foi pago e continua valendo.
func (s Status) Live() bool {
	return s == StatusPaid || s == StatusShipped || s == StatusDelivered || s == StatusVault
}

// Removed é quantas unidades saíram da linha com o pedido valendo.
func (l Line) Removed() int {
	n := 0
	for _, r := range l.Returns {
		if r.Live {
			n += r.Units
		}
	}
	return n
}

// DropClosedReturns esquece o que voltou com o pedido encerrado: ao valer de novo, ele
// vendeu essas unidades outra vez.
func (o *Order) DropClosedReturns() {
	for i := range o.Lines {
		o.Lines[i].Returns = slices.DeleteFunc(o.Lines[i].Returns, func(r Return) bool { return !r.Live })
	}
}

// FindReturn diz em que linha está a devolução, e em que posição. ok é falso quando ela
// não existe ou já foi desfeita.
func (o Order) FindReturn(id string) (line, at int, ok bool) {
	for i, l := range o.Lines {
		for j, r := range l.Returns {
			if r.ID == id {
				return i, j, true
			}
		}
	}
	return 0, 0, false
}
