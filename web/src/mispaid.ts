import type { Order } from "./api";

// Pagamento aprovado com valor diferente do total. O servidor deixa o pedido como
// "Pagamento falhou", igual a uma recusa comum, mas aqui o dinheiro do cliente entrou.
export interface Mispaid {
  number: number;
  // null: o valor pago não ficou escrito no pedido.
  paid: number | null;
  total: number;
}

export function mispaidOf(order: Pick<Order, "number" | "status" | "totals" | "mp" | "notes">): Mispaid | null {
  // Cancelar o pedido resolve o aviso; o reembolso muda a tentativa para "refunded".
  if (order.status !== "failed") {
    return null;
  }
  const total = order.totals.totalBRL;
  const attempts = order.mp.attempts ?? [];
  if (attempts.length > 0) {
    const hit = [...attempts]
      .reverse()
      .find((a) => a.status === "approved" && (a.amountBRL === undefined || Math.abs(a.amountBRL - total) >= 0.01));
    return hit ? { number: order.number, paid: hit.amountBRL ?? null, total } : null;
  }
  // Pedido de antes do registro das tentativas: "failed" com pagamento aprovado só
  // acontece quando o valor não bate, e o valor pago foi para a observação.
  if (order.mp.status !== "approved") {
    return null;
  }
  const noted = order.notes?.match(/valor pago (\d+(?:\.\d+)?) difere do total/);
  return { number: order.number, paid: noted ? Number(noted[1]) : null, total };
}

export function mispaidOrders(orders: Order[]): Mispaid[] {
  return orders.map(mispaidOf).filter((m) => m !== null);
}
