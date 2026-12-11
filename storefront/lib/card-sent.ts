// O cartão saiu deste navegador e ainda não se sabe se cobrou. A marca entra antes do
// envio: vale também para quem fecha ou recarrega a página no meio. Com ela, a página do
// pedido não oferece pagar de novo.
import type { OrderStatus } from "@/lib/checkout";

const KEY = "collecta.card-sent.";
/** Até o envio chegar ao servidor e ele dizer que está em aberto. */
const ARRIVE_MS = 60_000;

/** "rejected": o pedido já tinha uma recusa antes deste envio. */
type Sent = "first" | "rejected";

export function markCardSent(orderID: string, afterRejection: boolean): void {
  const sent: Sent = afterRejection ? "rejected" : "first";
  try {
    localStorage.setItem(KEY + orderID, `${sent}:${Date.now()}`);
  } catch {
    // sem armazenamento, só a tela do cartão segura o segundo pagamento
  }
}

/** Nada foi cobrado, ou o pedido já tem resposta. */
export function clearCardSent(orderID: string): void {
  try {
    localStorage.removeItem(KEY + orderID);
  } catch {
    // sem armazenamento, nada a apagar
  }
}

/** O cartão saiu deste navegador e a página do pedido ainda não viu a resposta. */
export function cardWasSent(orderID: string): boolean {
  try {
    return localStorage.getItem(KEY + orderID) !== null;
  } catch {
    return false;
  }
}

/**
 * Falta a resposta do último envio. Quem sabe é o servidor (open), que fecha o envio quando
 * ele é recusado. A marca deste navegador só vale enquanto o envio pode não ter chegado lá,
 * ou com o servidor antigo, que não diz. Sem open, o pedido recusado só responde pelo último
 * envio quando não havia recusa antes: senão, a situação pode ser a da tentativa anterior.
 */
export function awaitingCard(orderID: string, status: OrderStatus, open?: boolean): boolean {
  if (open) {
    return true;
  }
  if (status !== "pending" && status !== "failed") {
    return false;
  }
  let mark: string | null;
  try {
    mark = localStorage.getItem(KEY + orderID);
  } catch {
    return false;
  }
  const [sent, at] = (mark ?? "").split(":");
  if (open === false && !(Date.now() - Number(at) < ARRIVE_MS)) {
    return false;
  }
  return sent === "rejected" || (sent === "first" && status === "pending");
}
