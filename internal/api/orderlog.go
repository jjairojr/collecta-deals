package api

import "fmt"

// orderTag é o pedido como vai ao log: o número (#N), nunca o ID. O ID abre a página
// /pedido/<id>, com nome, itens, rastreio e pagamento (G888). Sem o pedido, só "sem número".
func (s *Server) orderTag(id string) string {
	if id != "" {
		if o, err := s.Checkout.Orders.Get(id); err == nil && o.Number > 0 {
			return fmt.Sprintf("#%d", o.Number)
		}
	}
	return "sem número"
}
