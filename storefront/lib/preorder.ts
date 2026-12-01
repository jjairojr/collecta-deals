// Pre-order dates (shipsFrom, AAAA-MM-DD, set on the dashboard) as the buyer reads
// them. A date that already went by promises nothing: the text says it is to be
// confirmed until the dashboard gets a new date, and then shows it again by itself.

export const PREORDER_TBD = "Pré-venda, data de envio a confirmar";

const STORE_TZ = "America/Sao_Paulo";

/** Today at the store, AAAA-MM-DD. */
export function storeToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: STORE_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** "2026-11-30" → "30/11". */
export function shipsFromLabel(date: string): string {
  const [, month, day] = date.split("-");
  return day && month ? `${day}/${month}` : date;
}

/** The date while it can still be promised (today or later); undefined after that. */
export function promisedDate(shipsFrom: string | undefined, today: string = storeToday()): string | undefined {
  return shipsFrom && shipsFrom >= today ? shipsFrom : undefined;
}

/** The line under a pre-order item in the cart, the checkout and the order. */
export function preorderLine(shipsFrom: string, today?: string): string {
  const date = promisedDate(shipsFrom, today);
  return date ? `Pré-venda · envio a partir de ${shipsFromLabel(date)}` : PREORDER_TBD;
}

/** The same in the middle of a list of notes (llms.txt). */
export function preorderNote(shipsFrom: string, today?: string): string {
  const date = promisedDate(shipsFrom, today);
  return date ? `pré-venda, envio a partir de ${shipsFromLabel(date)}` : "pré-venda, data de envio a confirmar";
}

/** What a whole order promises: the latest date, none while any item has no date, null without pre-order items. */
export function orderPreorder(lines: { shipsFrom?: string }[], today?: string): { date?: string } | null {
  const dates = lines.flatMap((l) => (l.shipsFrom ? [l.shipsFrom] : []));
  if (dates.length === 0) {
    return null;
  }
  return dates.every((d) => promisedDate(d, today)) ? { date: dates.sort()[dates.length - 1] } : {};
}

/** "6 produtos em estoque e 1 em pré-venda": a pre-order item is not in stock. `of` goes after the noun. */
export function stockCount(items: { shipsFrom?: string }[], one: string, many: string, of = ""): string {
  const pre = items.filter((i) => i.shipsFrom).length;
  const ready = items.length - pre;
  const count = (n: number) => `${n} ${n === 1 ? one : many}${of}`;
  if (pre === 0) {
    return `${count(ready)} em estoque`;
  }
  return ready === 0 ? `${count(pre)} em pré-venda` : `${count(ready)} em estoque e ${pre} em pré-venda`;
}
