import type { Order } from "./api";
import { hasTime } from "./format";

// Quanto tempo depois de uma compra paga outra igual ainda parece engano.
const WINDOW_MS = 24 * 60 * 60 * 1000;

type Source = Pick<Order, "id" | "number" | "status" | "lines" | "buyer" | "shipping" | "paidAt">;

export interface RepeatPurchase {
  // A compra igual, paga antes desta.
  number: number;
  // Quanto tempo antes.
  gapMS: number;
}

const paidStatuses: Order["status"][] = ["paid", "shipped", "delivered", "vault"];

const digits = (s: string) => s.replace(/\D/g, "");

function sameBuyer(a: Source["buyer"], b: Source["buyer"]): boolean {
  const cpf = digits(a.cpf);
  const email = a.email.trim().toLowerCase();
  return (cpf !== "" && cpf === digits(b.cpf)) || (email !== "" && email === b.email.trim().toLowerCase());
}

// basket é o que foi comprado, sem contar a ordem. O preço e a entrega podem ter mudado.
function basket(order: Source): string {
  const units = new Map<string, number>();
  for (const { sku, qty } of order.lines) {
    units.set(sku, (units.get(sku) ?? 0) + qty);
  }
  return JSON.stringify([...units].sort(([a], [b]) => (a < b ? -1 : 1)));
}

// repeatOf acha a última compra igual que o mesmo comprador pagou antes desta. Só avisa no
// pedido que ainda vai sair: depois de enviado ou estornado, não há o que confirmar. Quem
// juntou a um pedido pago já sabia dele.
export function repeatOf(order: Source, orders: Source[]): RepeatPurchase | null {
  if (order.status !== "paid" || order.shipping.joinOrder || !hasTime(order.paidAt) || order.lines.length === 0) {
    return null;
  }
  const paid = Date.parse(order.paidAt);
  const items = basket(order);
  let found: RepeatPurchase | null = null;
  for (const o of orders) {
    if (o.id === order.id || !paidStatuses.includes(o.status) || !hasTime(o.paidAt) || !sameBuyer(o.buyer, order.buyer)) {
      continue;
    }
    const gapMS = paid - Date.parse(o.paidAt);
    // Pagos no mesmo instante: o aviso fica só no de número maior.
    const first = gapMS > 0 || (gapMS === 0 && o.number < order.number);
    if (first && gapMS <= WINDOW_MS && (!found || gapMS < found.gapMS) && basket(o) === items) {
      found = { number: o.number, gapMS };
    }
  }
  return found;
}

export function repeatLabel({ number, gapMS }: RepeatPurchase): string {
  const minutes = Math.floor(gapMS / 60_000);
  const gap = minutes < 1 ? "menos de 1 min" : minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h`;
  return `Mesma compra do #${number}, paga ${gap} antes`;
}
