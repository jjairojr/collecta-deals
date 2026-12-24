package orders

import "time"

// StatusVault é o pedido pago que ficou guardado no cofre "Guarda na Collecta" (lote
// 258): sem frete agora, com o estoque já baixado, até o cliente pedir o envio. Só
// aparece depois que o cofre é ligado (internal/cofre); arquivos de antes não têm.
const StatusVault Status = "vault"

// Vault é o que o pedido guardado leva a mais. Arquivos de antes não têm o campo.
type Vault struct {
	// PixBRL é o valor dos itens no preço do Pix, gravado na compra: o frete grátis do
	// envio usa a mesma regra do checkout sobre a soma deles.
	PixBRL float64 `json:"pixBRL"`
	// Until é a data limite da guarda, gravada no pagamento.
	Until time.Time `json:"until,omitzero"`
	// Place é onde as cartas estão na loja, texto livre do painel.
	Place string `json:"place,omitempty"`
	// ShipOrder é o pedido que leva as cartas quando o cofre sai (o mais antigo do envio).
	// 0: ainda guardado.
	ShipOrder int `json:"shipOrder,omitempty"`
	// ReleasedAt é quando o cofre saiu para envio ou retirada.
	ReleasedAt time.Time `json:"releasedAt,omitzero"`
}

// VaultShip é o pedido do frete do "Enviar meu cofre": ele só cobra o frete. Orders são
// os números dos pedidos guardados que ele leva; Shipping e Address vão para o pedido
// base quando o frete é pago.
type VaultShip struct {
	Orders   []int    `json:"orders"`
	Shipping Shipping `json:"shipping"`
}

// Kept diz se o pedido foi comprado para o cofre e ainda não saiu dele.
func (o Order) Kept() bool {
	return o.Vault != nil && o.Vault.ShipOrder == 0 && o.Vault.ReleasedAt.IsZero()
}

// vaultTransition completa CanSetStatus: só o pedido guardado volta ao cofre, e ele sai
// do cofre só pelo envio do cliente ou pela retirada (entregue), nunca por pago ou
// enviado no painel, que deixaria o pedido sem endereço na fila de envio.
func vaultTransition(o Order, to Status) error {
	if to == StatusVault && !o.Kept() {
		return ErrTransition
	}
	if o.Kept() && (to == StatusPaid || to == StatusShipped) {
		return ErrTransition
	}
	return nil
}
