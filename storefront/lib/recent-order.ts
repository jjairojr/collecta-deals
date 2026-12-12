// Os últimos pedidos abertos neste navegador, por 2 horas: quem foi ao Mercado Pago e
// voltou lê, no checkout, que já existe um pedido, antes de pagar outra vez. Ficam só
// aqui. Não vão para a medição, para o registro nem para o endereço do checkout.
// Separado de lib/cart-order.ts: lá os itens saem quando a pessoa mexe no carrinho ou
// quando o pedido é pago, e o aviso continua valendo.
import { awaitingCard, cardWasSent } from "@/lib/card-sent";
import type { OrderStatus } from "@/lib/checkout";

export const RECENT_KEY = "collecta.recent-orders";
export const RECENT_MS = 2 * 60 * 60 * 1000;
/** Com o cartão enviado e sem resposta, enquanto o servidor ainda procura o pagamento. */
export const UNANSWERED_MS = 3 * 24 * 60 * 60 * 1000;
const RECENT_LIMIT = 3;

export interface RecentOrder {
  id: string;
  number: number;
  at: number;
  /** Já apareceu pago neste navegador. */
  paid?: true;
}

/**
 * "open": pode ter sido pago ou não. "confirming": o cartão saiu deste navegador e falta a
 * resposta, então pode ter cobrado. "paid": o pagamento entrou.
 */
export type RecentKind = "open" | "confirming" | "paid";

function valid(o: Partial<RecentOrder> | null): o is RecentOrder {
  if (!o || !/^[a-f0-9]{16}$/.test(String(o.id)) || !Number.isInteger(o.number) || typeof o.at !== "number") {
    return false;
  }
  const age = Date.now() - o.at;
  return age >= 0 && age < (cardWasSent(String(o.id)) ? UNANSWERED_MS : RECENT_MS);
}

/** Do mais novo para o mais velho. Vencido não aparece, e sai na próxima gravação. */
export function recentOrders(): RecentOrder[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "null");
    return Array.isArray(saved) ? saved.filter(valid) : [];
  } catch {
    return []; // guardado estragado ou sem armazenamento: sem aviso
  }
}

function write(orders: RecentOrder[]): void {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(orders.slice(0, RECENT_LIMIT)));
  } catch {
    // sem armazenamento não há o que lembrar
  }
}

/** O pedido acabou de ser criado e o pagamento vai abrir. */
export function rememberRecentOrder(id: string, number: number | undefined): void {
  if (number) {
    write([{ id, number, at: Date.now() }, ...recentOrders().filter((o) => o.id !== id)]);
  }
}

/** Recusado com certeza neste navegador: não há o que conferir nele. */
export function forgetRecentOrder(id: string): void {
  const saved = recentOrders();
  if (saved.some((o) => o.id === id)) {
    write(saved.filter((o) => o.id !== id));
  }
}

export function markRecentPaid(id: string): void {
  const saved = recentOrders();
  if (saved.some((o) => o.id === id && !o.paid)) {
    write(saved.map((o) => (o.id === id ? { ...o, paid: true } : o)));
  }
}

/**
 * O que o aviso diz. Nulo para o pedido que não vale mais. Sem resposta da loja
 * (`undefined`) vale o que já se sabia: nunca afirma que pagou nem que não pagou.
 * Recusado continua "open": o servidor também marca assim quando o valor pago não bate.
 * Vencido ou cancelado com o cartão em aberto (cardOpen) pode ter cobrado: segue "confirming".
 */
export function recentKind(
  order: RecentOrder,
  status: OrderStatus | "missing" | undefined,
  cardOpen?: boolean,
): RecentKind | null {
  switch (status) {
    case undefined:
      return order.paid ? "paid" : awaitingCard(order.id, "pending") ? "confirming" : "open";
    case "pending":
    case "failed":
      if (awaitingCard(order.id, status, cardOpen)) {
        return "confirming";
      }
      return Date.now() - order.at < RECENT_MS ? "open" : null;
    case "expired":
    case "cancelled":
      return awaitingCard(order.id, status, cardOpen) ? "confirming" : null;
    case "paid":
    case "shipped":
    case "delivered":
    case "oversold": // pago, com a loja conferindo o estoque
      return "paid";
    default:
      return null;
  }
}

/** Nestes o item comprado sai do carrinho, como na página do pedido. */
export function boughtFor(status: OrderStatus | "missing" | undefined): boolean {
  return status === "paid" || status === "shipped" || status === "delivered";
}
