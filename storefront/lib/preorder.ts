// Pre-order dates (shipsFrom, AAAA-MM-DD, set on the dashboard) as the buyer reads
// them. A date that already went by promises nothing. G1134: in the catalog, the
// item then leaves pre-order by itself (in stock, or sold out without units); the
// "to be confirmed" texts stay for lines that keep an old date, like an order.

export const PREORDER_TBD = "Pré-venda, data de envio a confirmar";

const STORE_TZ = "America/Sao_Paulo";

/** Today at the store, AAAA-MM-DD. */
export function storeToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: STORE_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/**
 * G953: agora na loja, AAAA-MM-DDTHH:MM (24 h). Os 10 primeiros caracteres são o storeToday.
 * Comparado como texto com outro AAAA-MM-DDTHH:MM; uma data sozinha conta como o começo dela.
 */
export function storeNow(now: Date = new Date()): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: STORE_TZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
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

/** What is known of a pre-order item where it shows: an order line has no slug or sku, only the name. */
export interface PreorderItem {
  shipsFrom?: string;
  slug?: string;
  sku?: string;
  name?: string;
}

// A promise of the owner for one product (Jairo, 01/12/2026: "Envio até 15/12,
// devolvo se atrasar"): the date is the latest one, with the money back, and not
// the first one as shipsFrom means for every other product. It holds only while
// the dashboard has this same date.
const SHIPS_BY = [
  {
    slug: "pokemon-gem-pack-vol-07",
    sku: "sealed|pokemon|(chn) caixa de booster - gem pack vol.7|||",
    name: "(CHN) Caixa de Booster - GEM Pack Vol.7",
    date: "2026-12-15",
  },
];

const REFUND = "Se não enviarmos até essa data, devolvemos o valor pago.";

function sameProduct(p: (typeof SHIPS_BY)[number], item: PreorderItem): boolean {
  const name = item.name?.replace(/ · Kit \d+ un$/, "");
  return item.slug === p.slug || item.sku?.split("#")[0] === p.sku || name === p.name;
}

/** The latest shipping date promised for this item, while it has not gone by ("" never goes by). */
export function shipsBy(item: PreorderItem, today: string = storeToday()): string | undefined {
  return SHIPS_BY.find((p) => p.date === item.shipsFrom && p.date >= today && sameProduct(p, item))?.date;
}

/** "2026-12-15" → "15/12/2026". */
function fullDate(date: string): string {
  return date.split("-").reverse().join("/");
}

function byLabel(date: string): string {
  return `Pré-venda · envio até ${shipsFromLabel(date)}`;
}

/** The whole promise, in the same words everywhere there is room for it. */
function byPromise(date: string): string {
  return `Pré-venda: envio até ${fullDate(date)}. ${REFUND}`;
}

/** The whole promise of an item that has one, or undefined. */
export function shipsByPromise(item: PreorderItem, today?: string): string | undefined {
  const by = shipsBy(item, today);
  return by && byPromise(by);
}

/** The line of a product card. */
export function preorderCard(item: PreorderItem & { shipsFrom: string }, today?: string): string {
  const by = shipsBy(item, today);
  if (by) {
    return byLabel(by);
  }
  const date = promisedDate(item.shipsFrom, today);
  return date ? `Envio a partir de ${shipsFromLabel(date)}` : PREORDER_TBD;
}

/** The badge of a home slide. */
export function preorderBadge(item: PreorderItem & { shipsFrom: string }, today?: string): string {
  const by = shipsBy(item, today);
  if (by) {
    return byLabel(by);
  }
  const date = promisedDate(item.shipsFrom, today);
  return date ? `Pré-venda · envio ${shipsFromLabel(date)}` : PREORDER_TBD;
}

/** The line of the phone buy bar: whoever buys there reads when it ships. */
export function preorderBar(item: PreorderItem, today?: string): string {
  const by = shipsBy(item, today);
  if (by) {
    return `Pré-venda: envio até ${shipsFromLabel(by)}`;
  }
  const date = promisedDate(item.shipsFrom, today);
  return date ? `Pré-venda: envio a partir de ${shipsFromLabel(date)}` : "Pré-venda: data a confirmar";
}

/** The line under a pre-order item in the cart and the checkout. */
export function preorderLine(item: PreorderItem & { shipsFrom: string }, today?: string): string {
  const by = shipsBy(item, today);
  if (by) {
    return byPromise(by);
  }
  const date = promisedDate(item.shipsFrom, today);
  return date ? `Pré-venda · envio a partir de ${shipsFromLabel(date)}` : PREORDER_TBD;
}

/** The same line in an order: the promise the buyer got stays, even after its date. `sent`: shipped or delivered. */
export function orderLine(item: PreorderItem & { shipsFrom: string }, sent: boolean, today?: string): string {
  const by = shipsBy(item, "");
  if (by) {
    return sent ? byLabel(by) : byPromise(by);
  }
  return preorderLine(item, sent ? "" : today);
}

/** The answer on the product page and in its FAQ. */
export function preorderAnswer(item: PreorderItem & { shipsFrom: string }, today?: string): string {
  const by = shipsBy(item, today);
  if (by) {
    return byPromise(by);
  }
  const date = promisedDate(item.shipsFrom, today);
  return date
    ? `O envio e a retirada na loja começam em ${shipsFromLabel(date)}.`
    : `${PREORDER_TBD}. Quando for confirmada, a data aparece na página do produto.`;
}

/** The same in the middle of a list of notes (llms.txt). */
export function preorderNote(item: PreorderItem & { shipsFrom: string }, today?: string): string {
  const by = shipsBy(item, today);
  if (by) {
    return byPromise(by);
  }
  const date = promisedDate(item.shipsFrom, today);
  return date ? `pré-venda, envio a partir de ${shipsFromLabel(date)}` : "pré-venda, data de envio a confirmar";
}

type OrderPreorder = { kind: "by" | "from"; date: string } | { kind: "tbd" } | { kind: "mixed" };

/**
 * What a whole order promises: the deadline when every pre-order item has the same
 * one; else the latest start, none while an item has no date; null without
 * pre-order items. A deadline next to another kind of date has no single answer.
 */
export function orderPreorder(lines: PreorderItem[], today?: string, byToday: string | undefined = today): OrderPreorder | null {
  const pre = lines.filter((l): l is PreorderItem & { shipsFrom: string } => Boolean(l.shipsFrom));
  if (pre.length === 0) {
    return null;
  }
  const by = pre.map((l) => shipsBy(l, byToday));
  if (by.some(Boolean)) {
    const [date] = by;
    return date && by.every((d) => d === date) ? { kind: "by", date } : { kind: "mixed" };
  }
  const dates = pre.map((l) => l.shipsFrom).sort();
  return dates.every((d) => promisedDate(d, today)) ? { kind: "from", date: dates[dates.length - 1] } : { kind: "tbd" };
}

/** With the deadline item and something in stock, all of it leaves together, until the deadline. */
function allTogether(lines: PreorderItem[], date: string): string | undefined {
  return lines.some((l) => !l.shipsFrom) ? `O pedido todo, com os itens em estoque, sai junto, até ${fullDate(date)}.` : undefined;
}

/** The note of the cart, only for the deadline item with something in stock; or null. */
export function cartNote(lines: PreorderItem[], today?: string): string | null {
  const p = orderPreorder(lines, today);
  const all = p?.kind === "by" ? allTogether(lines, p.date) : undefined;
  return all ?? null;
}

/** The note under the total of the checkout, or null. */
export function checkoutNote(lines: PreorderItem[], today?: string): string | null {
  const p = orderPreorder(lines, today);
  const together = "O envio ou a retirada acontece junto com o restante do pedido.";
  switch (p?.kind) {
    case "by":
      return `${byPromise(p.date)} ${allTogether(lines, p.date) ?? together}`;
    case "from":
      return `Este pedido tem item de pré-venda: o envio ou a retirada acontece a partir de ${shipsFromLabel(p.date)}, junto com o restante do pedido.`;
    case "tbd":
      return `Este pedido tem item de pré-venda, data de envio a confirmar. ${together}`;
    case "mixed":
      return `Este pedido tem itens de pré-venda com datas diferentes: veja a de cada item. ${together}`;
    default:
      return null;
  }
}

/** The note above PAGAR on the phone, where the summary is below the fold: only with the deadline item. */
export function payNote(lines: PreorderItem[], today?: string): string | null {
  const p = orderPreorder(lines, today);
  if (p?.kind === "by") {
    return [byPromise(p.date), allTogether(lines, p.date)].filter(Boolean).join(" ");
  }
  return p?.kind === "mixed" ? checkoutNote(lines, today) : null;
}

/** The note of an order page, or null. `sent`: shipped or delivered. */
export function orderNote(lines: PreorderItem[], sent: boolean, today?: string): string | null {
  const p = orderPreorder(lines, sent ? "" : today, "");
  switch (p?.kind) {
    case "by":
      return sent ? `Pré-venda: envio até ${fullDate(p.date)}.` : [byPromise(p.date), allTogether(lines, p.date)].filter(Boolean).join(" ");
    case "from":
      return `Seu pedido tem item de pré-venda: o envio ou a retirada acontece a partir de ${shipsFromLabel(p.date)}.`;
    case "tbd":
      return "Seu pedido tem item de pré-venda, data de envio a confirmar.";
    case "mixed":
      return "Seu pedido tem itens de pré-venda com datas diferentes: veja a de cada item.";
    default:
      return null;
  }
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
