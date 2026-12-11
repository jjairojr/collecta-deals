import type { Order, OrderPatch, OrderStatus } from "./api";
import { hasTime } from "./format";

type Shipped = Pick<
  Order,
  "id" | "number" | "status" | "shipping" | "lines" | "trackingCode" | "shippedAt" | "deliveredAt" | "buyer"
>;

// Os dois serviços da própria loja (internal/shipping/shipping.go): nenhum tem rastreio.
const ownServices = [-1, -2];

// Pedido que ainda precisa sair da loja, ou que vai precisar quando for pago.
const waiting: OrderStatus[] = ["pending", "paid", "oversold"];

const sentStatuses: OrderStatus[] = ["shipped", "delivered"];

const inTheBox = [...waiting, ...sentStatuses];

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

// joinedTo são os pedidos que juntaram com este, contando os que juntaram com um dos juntos.
function joinedTo<T extends Shipped>(base: T, orders: T[]): T[] {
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
    .filter((o) => o.number !== base.number && inside.has(o.number))
    .sort((a, b) => a.number - b.number);
}

// ridersOf são os pedidos que vão na caixa deste. Enquanto este não sai, quem já foi marcado
// como enviado continua aqui: os itens dele ainda precisam entrar na caixa.
export function ridersOf<T extends Shipped>(base: T, orders: T[]): T[] {
  return waiting.includes(base.status) ? joinedTo(base, orders).filter((o) => inTheBox.includes(o.status)) : [];
}

// ridersToMark são os juntos que mudam de situação com este. Depois que a caixa saiu, só
// quem foi dentro dela: o pago ficou na loja, e o que tem outro rastreio foi em outra caixa.
export function ridersToMark<T extends Shipped>(base: T, status: "shipped" | "delivered", orders: T[]): T[] {
  if (waiting.includes(base.status)) {
    return ridersOf(base, orders).filter((o) => o.status === "paid" || (status === "delivered" && o.status === "shipped"));
  }
  if (base.status !== "shipped" || status !== "delivered") {
    return [];
  }
  const sameBox = (o: T) => !o.trackingCode || compact(o.trackingCode) === compact(base.trackingCode ?? "");
  return joinedTo(base, orders).filter((o) => o.status === "shipped" && sameBox(o));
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
// Já marcado como enviado, só há dúvida quando o base foi desfeito sem nunca ter saído.
export function leftBehind<T extends Shipped>(order: T, orders: T[]): string | null {
  if (!order.shipping.joinOrder) {
    return null;
  }
  const box = boxOf(order, orders);
  const gone = box.id !== order.id && goneLabels[box.status];
  if (!gone) {
    return null;
  }
  if (waiting.includes(order.status)) {
    return `O #${box.number} ${gone}: combine outro envio`;
  }
  const undone = box.status === "cancelled" || box.status === "refunded";
  return order.status === "shipped" && undone && !hasTime(box.shippedAt) && !hasTime(box.deliveredAt)
    ? `O #${box.number} ${gone}: confira se os itens do #${order.number} saíram`
    : null;
}

// goesIn diz, no pedido junto, em que caixa ele vai. Some quando entra o aviso de leftBehind.
export function goesIn<T extends Shipped>(order: T, orders: T[]): string | null {
  if (!order.shipping.joinOrder || !waiting.includes(order.status)) {
    return null;
  }
  const box = boxOf(order, orders);
  return box.id !== order.id && waiting.includes(box.status) ? `Vai na caixa do #${box.number}` : null;
}

const correiosCode = /^[A-Z]{2}\d{9}[A-Z]{2}$/;

const compact = (code: string) => code.replace(/\s/g, "").toUpperCase();

// cleanTracking arruma o código dos Correios digitado com espaço ou minúscula. Outro
// código, de outra transportadora ou errado, fica como foi digitado.
export function cleanTracking(typed: string): string {
  const code = compact(typed);
  return correiosCode.test(code) ? code : typed.trim();
}

export interface TrackingDoubt {
  title: string;
  reasons: string[];
  confirm: string;
  // Código duvidoso vai sozinho para o cliente: o botão de destaque é o de corrigir.
  fix: boolean;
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
      ? { title: "Enviar sem rastreio?", reasons: ["O cliente não recebe o código para acompanhar."], confirm: "Enviar sem rastreio", fix: false }
      : null;
  }
  const usedBy = orders.filter((o) => o.id !== order.id && o.trackingCode && compact(o.trackingCode) === compact(code));
  const reasons = usedBy.map((o) => `O pedido #${o.number}, de ${o.buyer.name}, já usa este código.`);
  if (/correios/i.test(order.shipping.company) && !correiosCode.test(code)) {
    reasons.unshift(`“${code}” não tem o formato dos Correios, que é como AA123456789BR.`);
  }
  return reasons.length > 0 ? { title: "Confira o código. Gravar assim?", reasons, confirm: "Gravar assim", fix: true } : null;
}

function names(numbers: number[]): string {
  const all = numbers.map((n) => `#${n}`);
  return all.length < 2 ? all.join("") : `${all.slice(0, -1).join(", ")} e ${all[all.length - 1]}`;
}

export function togetherTitle(riders: number[], left = false): string {
  return riders.length === 1
    ? `O ${names(riders)} ${left ? "foi" : "vai"} no mesmo pacote. Marcar os dois?`
    : `${names(riders)} ${left ? "foram" : "vão"} no mesmo pacote. Marcar os ${riders.length + 1}?`;
}

// HalfwayError é a marcação em conjunto que parou no meio.
export class HalfwayError extends Error {}

// halfway conta o que ficou gravado quando a marcação em conjunto para no meio.
export function halfway(status: "shipped" | "delivered", done: number[], missing: number[], reason: string): HalfwayError {
  const saved = done.length > 0 ? `Marcado como ${status === "shipped" ? "enviado" : "entregue"}: ${names(done)}.` : "";
  const why = reason && !/[.!?]$/.test(reason) ? `${reason}.` : reason;
  return new HalfwayError(
    [saved, `Falta: ${names(missing)}.`, why, "Tente de novo: só grava o que falta."].filter(Boolean).join(" "),
  );
}
