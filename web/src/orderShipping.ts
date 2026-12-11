import type { Order, OrderStatus } from "./api";

type Shipped = Pick<Order, "id" | "number" | "status" | "shipping" | "lines">;

// Pedido que ainda precisa sair da loja, ou que vai precisar quando for pago.
const waiting: OrderStatus[] = ["pending", "paid", "oversold"];

export function unitsOf(order: Pick<Order, "lines">): number {
  return order.lines.reduce((sum, l) => sum + l.qty, 0);
}

// boxOf é o pedido que leva a caixa. Dá para juntar com um pedido que já é junto: vale o
// fim da corrente, e a situação dos que estão no meio não muda onde os itens vão.
function boxOf<T extends Shipped>(order: T, orders: T[]): T {
  const seen = new Set<number>();
  let box = order;
  while (box.shipping.joinOrder && !seen.has(box.number)) {
    seen.add(box.number);
    const base = orders.find((o) => o.number === box.shipping.joinOrder);
    if (!base) {
      break;
    }
    box = base;
  }
  return box;
}

// ridersOf são os pedidos que vão na caixa deste, contando os que juntaram com um dos
// juntos. Enquanto este não sai, quem já foi marcado como enviado continua aqui: os itens
// dele ainda precisam entrar na caixa.
export function ridersOf<T extends Shipped>(base: T, orders: T[]): T[] {
  if (!waiting.includes(base.status)) {
    return [];
  }
  const inside = new Set([base.number]);
  for (let before = 0; before !== inside.size; ) {
    before = inside.size;
    for (const o of orders) {
      if (o.shipping.joinOrder && inside.has(o.shipping.joinOrder)) {
        inside.add(o.number);
      }
    }
  }
  return orders
    .filter((o) => o.number !== base.number && inside.has(o.number) && (waiting.includes(o.status) || marked(o)))
    .sort((a, b) => a.number - b.number);
}

function marked(order: Pick<Order, "status">): boolean {
  return order.status === "shipped" || order.status === "delivered";
}

const riderStates: Partial<Record<OrderStatus, string>> = {
  pending: ", aguardando pagamento",
  oversold: ", pago sem estoque",
  shipped: ", já marcado como enviado",
  delivered: ", já marcado como entregue",
};

export function riderLabel(rider: Shipped): string {
  const units = unitsOf(rider);
  return `#${rider.number} (${units} ${units === 1 ? "item" : "itens"}${riderStates[rider.status] ?? ""})`;
}

const goneLabels: Partial<Record<OrderStatus, string>> = {
  shipped: "já foi enviado",
  delivered: "já foi entregue",
  cancelled: "foi cancelado",
  refunded: "foi reembolsado",
};

// leftBehind avisa no pedido junto que a caixa em que ele ia não vai mais levar os itens.
export function leftBehind<T extends Shipped>(order: T, orders: T[]): string | null {
  if (!order.shipping.joinOrder || !waiting.includes(order.status)) {
    return null;
  }
  const box = boxOf(order, orders);
  const gone = box.id !== order.id && goneLabels[box.status];
  return gone ? `O #${box.number} ${gone}: combine outro envio` : null;
}

function names(numbers: number[]): string {
  const all = numbers.map((n) => `#${n}`);
  return all.length < 2 ? all.join("") : `${all.slice(0, -1).join(", ")} e ${all[all.length - 1]}`;
}

export function togetherTitle(riders: number[]): string {
  return riders.length === 1
    ? `O ${names(riders)} vai no mesmo pacote. Marcar os dois?`
    : `${names(riders)} vão no mesmo pacote. Marcar os ${riders.length + 1}?`;
}

// HalfwayError é a marcação em conjunto que parou no meio.
export class HalfwayError extends Error {}

// halfway conta o que ficou gravado quando a marcação em conjunto para no meio.
export function halfway(status: "shipped" | "delivered", done: number[], missing: number[], err: unknown): HalfwayError {
  const saved = done.length > 0 ? `Marcado como ${status === "shipped" ? "enviado" : "entregue"}: ${names(done)}. ` : "";
  return new HalfwayError(`${saved}Falta: ${names(missing)}. ${reasonOf(err)}Tente de novo: só grava o que falta.`);
}

// O navegador avisa a queda de conexão com um TypeError em inglês; o que vem do servidor
// já está em português.
function reasonOf(err: unknown): string {
  if (err instanceof TypeError) {
    return "A conexão caiu. ";
  }
  const text = err instanceof Error ? err.message.trim() : "";
  return text && `${text}${/[.!?]$/.test(text) ? "" : "."} `;
}
