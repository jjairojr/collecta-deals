import type { Order, OrderPatch, OrderStatus } from "./api";

type Shipped = Pick<Order, "id" | "number" | "status" | "shipping" | "lines" | "trackingCode">;

// Os dois serviços da própria loja (internal/shipping/shipping.go): nenhum tem rastreio.
const ownServices = [-1, -2];

// Pedido que ainda precisa sair da loja, ou que vai precisar quando for pago.
const waiting: OrderStatus[] = ["pending", "paid", "oversold"];

const sentStatuses: OrderStatus[] = ["shipped", "delivered"];

export function unitsOf(order: Pick<Order, "lines">): number {
  return order.lines.reduce((sum, l) => sum + l.qty, 0);
}

// packingLabel é o que conferir na hora de separar: "15 unidades, 12 produtos".
export function packingLabel(order: Pick<Order, "lines">): string {
  const units = unitsOf(order);
  const products = order.lines.length;
  return `${units} unidade${units === 1 ? "" : "s"}, ${products} produto${products === 1 ? "" : "s"}`;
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

// ridersOf são os pedidos que vão na caixa deste e ainda não saíram, contando os que
// juntaram com um dos juntos.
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
    .filter((o) => o.number !== base.number && inside.has(o.number) && waiting.includes(o.status))
    .sort((a, b) => a.number - b.number);
}

export function riderLabel(rider: Shipped): string {
  const units = unitsOf(rider);
  const state = rider.status === "pending" ? ", aguardando pagamento" : rider.status === "oversold" ? ", pago sem estoque" : "";
  return `#${rider.number} (${units} ${units === 1 ? "item" : "itens"}${state})`;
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

export interface TrackingDoubt {
  title: string;
  reasons: string[];
  confirm: string;
}

// trackingDoubt é o que perguntar antes de gravar o rastreio, que vai sozinho para o
// cliente. Só pergunta: depois do sim, grava do mesmo jeito.
export function trackingDoubt<T extends Shipped>(order: T, sent: OrderPatch, orders: T[]): TrackingDoubt | null {
  if (ownServices.includes(order.shipping.serviceID)) {
    return null;
  }
  const leaving = sent.status === "shipped" && !sentStatuses.includes(order.status);
  const code = sent.trackingCode ?? order.trackingCode ?? "";
  if (!leaving && (sent.trackingCode === undefined || code === (order.trackingCode ?? ""))) {
    return null;
  }
  if (code === "") {
    return leaving
      ? { title: "Enviar sem rastreio?", reasons: ["O cliente não recebe o código para acompanhar."], confirm: "Enviar sem rastreio" }
      : null;
  }
  const same = (a: string) => a.replace(/\s/g, "").toUpperCase();
  const usedBy = orders.filter((o) => o.id !== order.id && o.trackingCode && same(o.trackingCode) === same(code));
  const reasons = usedBy.map((o) => `O pedido #${o.number} já usa este código.`);
  if (/correios/i.test(order.shipping.company) && !/^[A-Z]{2}\d{9}[A-Z]{2}$/.test(code)) {
    reasons.unshift(`“${code}” não tem o formato dos Correios, AA123456789BR.`);
  }
  return reasons.length > 0 ? { title: "Confira o código. Gravar assim?", reasons, confirm: "Gravar assim" } : null;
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

// halfway conta o que ficou gravado quando a marcação em conjunto para no meio.
export function halfway(done: number[], missing: number[], reason: string): string {
  return `${done.length > 0 ? `Marcado: ${names(done)}. ` : ""}Não marcado: ${names(missing)}. ${reason}`;
}
