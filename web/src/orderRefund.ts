import type { Order, OrderStatus } from "./api";

// O painel só muda o pedido: quem devolve o dinheiro é a loja, no Mercado Pago.

type Money = Pick<Order, "mp" | "status">;

// moneySeen é o que o Mercado Pago já avisou do pagamento deste pedido. O aviso que chega
// depois de o pedido virar "Reembolsado" fica só nas tentativas. Contestação não é devolução:
// a loja pode ganhar a disputa, e devolver também pagaria duas vezes.
function moneySeen({ mp }: Pick<Order, "mp">): "refunded" | "charged_back" | null {
  const own = (mp.attempts ?? []).filter((a) => !mp.paymentID || a.paymentID === mp.paymentID);
  const seen = [mp.status, ...own.map((a) => a.status)];
  return seen.includes("refunded") ? "refunded" : seen.includes("charged_back") ? "charged_back" : null;
}

const payment = ({ mp }: Pick<Order, "mp">) => (mp.paymentID ? `, pagamento ${mp.paymentID}` : "");
const contested = (order: Pick<Order, "mp">) =>
  `Pagamento contestado no cartão. Confira no Mercado Pago${payment(order)}.`;

// moneyWarning vai na pergunta antes de mudar o status. "Sem estoque" também foi pago.
export function moneyWarning(order: Money, target: OrderStatus): string | null {
  const closes = target === "refunded" || (target === "cancelled" && order.status === "oversold");
  const seen = moneySeen(order);
  if (target === order.status || !closes || seen === "refunded") {
    return null;
  }
  return seen === "charged_back"
    ? contested(order)
    : `Isto não devolve o dinheiro. Devolva no Mercado Pago${payment(order)}.`;
}

// moneyStatus nunca afirma que o dinheiro não voltou: o aviso pode ter se perdido.
export function moneyStatus(order: Money): { returned: boolean; text: string } | null {
  if (order.status !== "refunded") {
    return null;
  }
  switch (moneySeen(order)) {
    case "refunded":
      return { returned: true, text: "Devolvido no Mercado Pago." };
    case "charged_back":
      return { returned: false, text: contested(order) };
    default: {
      const id = order.mp.paymentID ? ` ${order.mp.paymentID}` : "";
      return { returned: false, text: `Não vimos a devolução no Mercado Pago. Confira o pagamento${id}.` };
    }
  }
}

// returnsSeveral: mudar o status devolve tudo o que saiu, sem escolher.
export function returnsSeveral(order: Pick<Order, "lines">): boolean {
  return order.lines.reduce((n, l) => n + (l.tradeIDs?.length ? l.qty : 0), 0) > 1;
}
