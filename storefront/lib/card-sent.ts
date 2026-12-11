// O cartão saiu deste navegador e ainda não se sabe se cobrou. A marca entra antes do
// envio: vale também para quem fecha ou recarrega a página no meio. Com ela, a página do
// pedido não oferece pagar de novo.
import type { OrderStatus } from "@/lib/checkout";

const KEY = "collecta.card-sent.";

/** "rejected": o pedido já tinha uma recusa antes deste envio. */
type Sent = "first" | "rejected";

export function markCardSent(orderID: string, afterRejection: boolean): void {
  const sent: Sent = afterRejection ? "rejected" : "first";
  try {
    localStorage.setItem(KEY + orderID, sent);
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

/**
 * Falta a resposta do último envio. O pedido recusado só responde por ele quando não havia
 * recusa antes: senão, a situação pode ser a da tentativa anterior.
 */
export function awaitingCard(orderID: string, status: OrderStatus): boolean {
  if (status !== "pending" && status !== "failed") {
    return false;
  }
  let sent: string | null;
  try {
    sent = localStorage.getItem(KEY + orderID);
  } catch {
    return false;
  }
  return sent === "rejected" || (sent === "first" && status === "pending");
}
