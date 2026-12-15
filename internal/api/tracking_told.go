package api

import (
	"net/http"
	"time"

	"opdeals/internal/orders"
)

// trackingMark é a marca "Rastreio não avisado" do painel: a falha gravada para o código de
// agora ou, sem ela, o motivo de a fila nunca mandar. nil: não há marca.
func trackingMark(o orders.Order, now time.Time) *orders.TrackingFailure {
	if f := o.TrackingFailure; f != nil && sameTracking(f.Code, o.TrackingCode) {
		return f
	}
	return trackingUntold(o, now)
}

// toldByHand diz se a loja já avisou por fora o código que o pedido tem agora.
func toldByHand(o orders.Order) bool {
	return o.TrackingToldByHand != nil && sameTracking(o.TrackingToldByHand.Code, o.TrackingCode)
}

// toldInput traz o código que a tela mostrava: se mudou, o cliente foi avisado de outro.
type toldInput struct {
	Code string `json:"code"`
}

// O painel mostra estas duas como vêm, sem outro começo.
const (
	toldLeftShipped = "O pedido não está mais em Enviado. Nada foi salvo. Atualize a página."
	toldCodeChanged = "O código de rastreio mudou e nada foi salvo. Atualize a página e envie o código novo ao cliente."
)

func (in toldInput) check(o *orders.Order) error {
	if o.Status != orders.StatusShipped {
		return refuse(toldLeftShipped)
	}
	if o.TrackingCode == "" || !sameTracking(in.Code, o.TrackingCode) {
		return refuse(toldCodeChanged)
	}
	return nil
}

// handleTrackingTold grava que a loja avisou o rastreio por fora (G751). Não manda mensagem e
// não mexe no registro do aviso automático.
func (s *Server) handleTrackingTold(w http.ResponseWriter, r *http.Request) {
	var in toldInput
	s.changeReturns(w, r, &in, func(o *orders.Order, _ time.Time) (string, error) {
		if err := in.check(o); err != nil {
			return "", err
		}
		if toldByHand(*o) {
			return "", nil
		}
		now := s.psNow()
		if trackingMark(*o, now) == nil {
			return "", refuse(orderChanged)
		}
		o.TrackingToldByHand = &orders.TrackingTold{Code: o.TrackingCode, At: now}
		return "", nil
	})
}

// handleUndoTrackingTold desfaz o toque: a marca volta se o motivo dela ainda vale.
func (s *Server) handleUndoTrackingTold(w http.ResponseWriter, r *http.Request) {
	var in toldInput
	s.changeReturns(w, r, &in, func(o *orders.Order, _ time.Time) (string, error) {
		if err := in.check(o); err != nil {
			return "", err
		}
		o.TrackingToldByHand = nil
		return "", nil
	})
}
