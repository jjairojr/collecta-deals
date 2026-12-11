import type { Order } from "./api";

// Avisos da tela Pedidos para o balcão (lote 131). Os textos são os do design.md,
// "Pedidos no balcão".

type Source = Pick<Order, "status" | "paymentMethod" | "mp">;

// cardConfirming: o cartão ainda está em análise no Mercado Pago ou no banco do cliente.
export function cardConfirming(o: Source): boolean {
  return o.status === "pending" && o.paymentMethod === "card" && (Boolean(o.mp.siteCardOpen) || o.mp.status === "in_process");
}

export const CARD_LINE = "Cartão em confirmação";

export const CARD_BOX =
  "O cartão ainda está em confirmação no Mercado Pago ou no banco do cliente. Não cancele. Se for aprovado, o pedido vira Pago sozinho. Se for recusado, vira Pagamento falhou. Se o cliente perguntar, diga que não precisa pagar de novo.";

export const CARD_CANCEL =
  "O cartão ainda está em confirmação. Se o Mercado Pago aprovar depois, este pedido volta como Pago, ou Sem estoque se o item já tiver saído.";
