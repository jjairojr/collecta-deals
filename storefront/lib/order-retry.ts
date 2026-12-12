import type { CardForm } from "@/lib/card-in-site";
import type { PublicOrder } from "@/lib/checkout";

// TENTAR DE NOVO do pedido recusado (lote 121). A recusa do cartão no site soltou a
// reserva, e só o cartão do site confere o estoque antes de cobrar de novo; a página do
// Mercado Pago cobraria sem conferir. A recusa na página segura a reserva (lote 116) e
// continua indo para lá.
export type RetryAction =
  | { kind: "site"; form: CardForm }
  | { kind: "page"; href: string }
  | { kind: "cart" };

export function retryAction(order: Pick<PublicOrder, "siteRefusal" | "cardForm" | "initPoint">): RetryAction {
  if (order.siteRefusal) {
    return order.cardForm ? { kind: "site", form: order.cardForm } : { kind: "cart" };
  }
  return order.initPoint ? { kind: "page", href: order.initPoint } : { kind: "cart" };
}
