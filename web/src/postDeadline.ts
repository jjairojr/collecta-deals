import type { Order } from "./api";

// G840 (lote 269): até quando postar o pedido pago e a previsão que o cliente viu. É a
// mesma conta do site, em storefront/lib/christmas.ts (addBusinessDays, postedOn e
// deliveryBy) com o 1 dia útil de storefront/lib/store.ts (SHIPPING.handlingDays).
// Só lê o pedido: o frete, o prazo e o status não mudam.

/** O dia útil que a loja tem para postar, o mesmo de SHIPPING.handlingDays[1] do site. */
const HANDLING_DAYS = 1;

/** Os feriados que o site pula na conta (MM-DD), os mesmos de christmas.ts. */
const HOLIDAYS = new Set(["12-25", "01-01"]);

/** Último dia em que o presente chega a tempo. De 25/12 em diante, nenhum destaque. */
export const CHRISTMAS_EVE = "2026-12-24";

/** PickupServiceID e JoinServiceID, em internal/shipping/shipping.go: retirar na loja e ir junto de outro pedido. */
const PICKUP_SERVICE = -1;
const JOIN_SERVICE = -2;

const storeDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" });

/** O dia em Brasília (AAAA-MM-DD) de uma hora gravada. Vazio quando não há hora. */
export function storeDate(at: string | undefined): string {
  const d = at && !at.startsWith("0001-") ? new Date(at) : null;
  return d && !Number.isNaN(d.getTime()) ? storeDay.format(d) : "";
}

/** A data `days` dias úteis depois de `date`: de segunda a sexta, sem 25/12 e 01/01. */
export function addBusinessDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  for (let left = days; left > 0; ) {
    d.setUTCDate(d.getUTCDate() + 1);
    const weekday = d.getUTCDay();
    if (weekday !== 0 && weekday !== 6 && !HOLIDAYS.has(d.toISOString().slice(5, 10))) {
      left--;
    }
  }
  return d.toISOString().slice(0, 10);
}

/** O dia de postar contado a partir de `day`, como o postedOn do site. */
function postedOn(o: Pick<Order, "lines">, day: string, dropLatePreorder: boolean): string | undefined {
  const preorder = o.lines.flatMap((l) => (l.shipsFrom ? [l.shipsFrom] : []));
  if (dropLatePreorder && preorder.some((d) => d < day)) {
    return undefined;
  }
  const days = [addBusinessDays(day, HANDLING_DAYS), ...preorder].sort();
  return days[days.length - 1];
}

/** Se o pedido sai pelo correio com postagem própria: nem retirada, nem junto de outro. */
function postsItself(o: Pick<Order, "shipping">): boolean {
  return o.shipping.serviceID !== PICKUP_SERVICE && o.shipping.serviceID !== JOIN_SERVICE;
}

/**
 * Até quando postar (AAAA-MM-DD): o dia do pagamento mais 1 dia útil ou, com pré-venda, a
 * saída mais tarde. Só no pedido pago que sai pelo correio; sem hora do pagamento, nada.
 */
export function postBy(o: Pick<Order, "status" | "shipping" | "lines" | "paidAt">): string | undefined {
  return o.status === "paid" ? deadlineOf(o) : undefined;
}

/** O prazo sem olhar o status: o pedido que acabou de ser enviado não pula de lugar na lista. */
function deadlineOf(o: Pick<Order, "shipping" | "lines" | "paidAt">): string | undefined {
  const paid = storeDate(o.paidAt);
  return postsItself(o) && paid ? postedOn(o, paid, false) : undefined;
}

/**
 * A previsão de entrega que o cliente viu no checkout: o dia do pedido, mais o dia de
 * postar, mais o prazo da cotação, como o deliveryBy do site. Sem prazo ou com pré-venda
 * já vencida no checkout, o site não mostrou data, e aqui também não há.
 */
export function promisedBy(o: Pick<Order, "shipping" | "lines" | "createdAt">): string | undefined {
  const day = storeDate(o.createdAt);
  if (!postsItself(o) || !day || !(o.shipping.deliveryDays > 0)) {
    return undefined;
  }
  const posted = postedOn(o, day, true);
  return posted && addBusinessDays(posted, o.shipping.deliveryDays);
}

const WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

/** "2026-12-22" → "ter, 22/12", como no site. */
export function dayLabel(date: string): string {
  const weekday = WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()];
  return `${weekday}, ${date.slice(8, 10)}/${date.slice(5, 7)}`;
}

export interface PostDeadline {
  /** Até quando postar, AAAA-MM-DD. */
  by: string;
  /** "Postar até ter, 22/12" ou "Postar hoje". */
  line: string;
  /** O prazo já passou. */
  late: boolean;
  /** "Previsão qui, 24/12": a data que o cliente viu. Vazio quando ele não viu data. */
  promised: string;
  /** Até 24/12, o cliente viu uma previsão até 24/12 e o pedido não está atrasado. */
  christmas: boolean;
}

/** O que a linha de "A enviar" mostra do prazo. Nada fora do pedido pago pelo correio. */
export function postDeadline(
  o: Pick<Order, "status" | "shipping" | "lines" | "paidAt" | "createdAt">,
  now: Date,
): PostDeadline | null {
  const by = postBy(o);
  if (!by) {
    return null;
  }
  const today = storeDay.format(now);
  const promised = promisedBy(o);
  const late = today > by;
  return {
    by,
    line: by === today ? "Postar hoje" : `Postar até ${dayLabel(by)}`,
    late,
    promised: promised ? `Previsão ${dayLabel(promised)}` : "",
    // Atrasado não leva o selo: "Chega até 24/12" num pedido que já passou do prazo engana quem posta.
    christmas: !late && today <= CHRISTMAS_EVE && promised !== undefined && promised <= CHRISTMAS_EVE,
  };
}

/**
 * "A enviar" com o mais urgente no topo: pelo "postar até", e no mesmo dia quem pagou
 * antes. Retirada, pedido que vai junto e pedido sem hora do pagamento ficam depois, na
 * ordem em que vieram. O pedido aberto que acabou de ser enviado fica no mesmo lugar.
 */
export function byPostDeadline<T extends Pick<Order, "shipping" | "lines" | "paidAt">>(orders: T[]): T[] {
  const keyed = orders.map((o, i) => ({ o, i, by: deadlineOf(o) ?? "", paid: Date.parse(o.paidAt) || 0 }));
  keyed.sort((a, b) => {
    if (a.by !== b.by) {
      return !a.by ? 1 : !b.by ? -1 : a.by < b.by ? -1 : 1;
    }
    if (a.by && a.paid !== b.paid) {
      return a.paid < b.paid ? -1 : 1;
    }
    return a.i - b.i;
  });
  return keyed.map((k) => k.o);
}
