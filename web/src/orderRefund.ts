import type { Order, OrderStatus } from "./api";

// O painel só muda o pedido: quem devolve o dinheiro é a loja, no Mercado Pago.

type Money = Pick<Order, "mp" | "status">;

// moneySeen é o que o Mercado Pago já avisou do pagamento deste pedido. O aviso que chega
// depois de o pedido virar "Reembolsado" fica só nas tentativas. Contestação não é devolução:
// a loja pode ganhar a disputa, e devolver também pagaria duas vezes.
function moneySeen({ mp }: Pick<Order, "mp">): "refunded" | "charged_back" | null {
  const seen = [mp.status, ...ownAttempts(mp).map((a) => a.status)];
  return seen.includes("refunded") ? "refunded" : seen.includes("charged_back") ? "charged_back" : null;
}

function ownAttempts(mp: Order["mp"]) {
  return (mp.attempts ?? []).filter((a) => !mp.paymentID || a.paymentID === mp.paymentID);
}

// O pagamento devolvido em parte continua "approved" no Mercado Pago: só o detalhe muda, e
// depois de pago ele fica só nas tentativas.
export function partlyBack({ mp }: Pick<Order, "mp">): boolean {
  return [mp.statusDetail, ...ownAttempts(mp).map((a) => a.statusDetail)].includes("partially_refunded");
}

const payment = ({ mp }: Pick<Order, "mp">) => (mp.paymentID ? `, pagamento ${mp.paymentID}` : "");
const contested = (order: Pick<Order, "mp">) =>
  `Pagamento contestado no cartão. Confira no Mercado Pago${payment(order)}.`;

// moneyWarning vai na pergunta antes de mudar o status. "Sem estoque" também foi pago.
export function moneyWarning(order: Money, target: OrderStatus): string | null {
  const closes = target === "refunded" || (target === "cancelled" && order.status === "oversold");
  return target === order.status || !closes ? null : stockOnly(order);
}

// stockOnly vai em toda ação que mexe no estoque e não no dinheiro.
export function stockOnly(order: Pick<Order, "mp">): string | null {
  switch (moneySeen(order)) {
    case "refunded":
      return null;
    case "charged_back":
      return contested(order);
    default:
      if (partlyBack(order)) {
        return `Parte do dinheiro já foi devolvida no Mercado Pago${payment(order)}. Confira o valor antes de devolver mais.`;
      }
      return `Isto não devolve o dinheiro. Devolva no Mercado Pago${payment(order)}.`;
  }
}

// moneyStatus nunca afirma que o dinheiro não voltou: o aviso pode ter se perdido.
export function moneyStatus(order: Money): { returned: boolean; text: string } | null {
  const seen = moneySeen(order);
  if (seen === null && partlyBack(order)) {
    return { returned: false, text: "Parte do dinheiro já foi devolvida no Mercado Pago. Confira o valor lá." };
  }
  if (order.status !== "refunded") {
    return null;
  }
  switch (seen) {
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
