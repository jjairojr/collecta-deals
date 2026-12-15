import type { Order } from "./api";
import { hasTime } from "./format";
import { isPickup, storeDayOf } from "./orderAddress";
import { boxOf } from "./orderReturn";

// O que a loja precisa saber para postar o pedido certo e na ordem (lote 232).

const DAY_MS = 86_400_000;

const paidTime = (o: Pick<Order, "paidAt">) => (hasTime(o.paidAt) ? Date.parse(o.paidAt) || 0 : 0);

/** Quem pagou primeiro vem primeiro. Sem a hora do pagamento, o pedido vai para o topo. */
export function oldestPaidFirst<T extends Pick<Order, "paidAt" | "number">>(orders: T[]): T[] {
  return [...orders].sort((a, b) => paidTime(a) - paidTime(b) || a.number - b.number);
}

// Os mesmos feriados da vitrine (storefront/lib/christmas.ts).
const holidays = ["12-25", "01-01"];

/** Quantos dias úteis vão do dia `from` até o dia `to`, sem contar o primeiro. */
function businessDays(from: string, to: string): number {
  let days = 0;
  for (let at = Date.parse(from) + DAY_MS; at <= Date.parse(to); at += DAY_MS) {
    const day = new Date(at);
    if (day.getUTCDay() % 6 !== 0 && !holidays.includes(day.toISOString().slice(5, 10))) {
      days++;
    }
  }
  return days;
}

/** A última data de pré-venda, depois de hoje, do que ainda está no pedido. Vazio: já pode sair. */
export function preorderAhead(o: Pick<Order, "lines">, now: Date): string {
  const today = storeDayOf(now);
  return o.lines.reduce(
    (last, l) => (l.shipsFrom && l.shipsFrom > today && l.shipsFrom > last && boxOf(l).count > 0 ? l.shipsFrom : last),
    "",
  );
}

/**
 * Há quantos dias o pedido foi pago e ainda não saiu, pelo calendário de Brasília. `late`: passou
 * do dia útil que a loja promete para postar. Retirada não tem: ela já mostra a própria espera.
 */
export function paidWait(
  o: Pick<Order, "status" | "paidAt" | "shipping" | "lines">,
  now: Date,
): { text: string; late: boolean } | null {
  if (o.status !== "paid" || isPickup(o) || paidTime(o) === 0) {
    return null;
  }
  const paid = storeDayOf(new Date(o.paidAt));
  const today = storeDayOf(now);
  const days = Math.max(0, (Date.parse(today) - Date.parse(paid)) / DAY_MS);
  return {
    text: days === 0 ? "Pago hoje" : `Pago há ${days} ${days === 1 ? "dia" : "dias"}`,
    late: businessDays(paid, today) > 1 && preorderAhead(o, now) === "",
  };
}
