import type { Order } from "./api";
import { hasWords, plain } from "./search";

// G955 (rodada 22/12, P1, P5 e P7): a lista de pedidos num dia cheio. Só tela: nenhum
// dado, status ou regra de pedido muda.

/** PickupServiceID, em internal/shipping/shipping.go. */
const PICKUP_SERVICE = -1;

/**
 * A linha de resumo no lugar dos cartões, fora de "Todos":
 * "22 a enviar (16 postar, 6 retirar) · 0 enviados · R$ 5.406,27 pagos".
 * `paidText` é a receita já em reais, a mesma do cartão "Receita paga".
 */
export function summaryLine(orders: Pick<Order, "status" | "shipping">[], paidText: string): string {
  const toShip = orders.filter((o) => o.status === "paid");
  const pickups = toShip.filter((o) => o.shipping.serviceID === PICKUP_SERVICE).length;
  const posts = toShip.length - pickups;
  const shipped = orders.filter((o) => o.status === "shipped").length;
  const split = [posts > 0 ? `${posts} postar` : "", pickups > 0 ? `${pickups} retirar` : ""].filter(Boolean);
  const head = toShip.length > 0 && split.length > 1 ? `${toShip.length} a enviar (${split.join(", ")})` : `${toShip.length} a enviar`;
  return `${head} · ${shipped} ${shipped === 1 ? "enviado" : "enviados"} · ${paidText} pagos`;
}

/** O que a busca lê de cada pedido. Linhas, rastreio e nota podem faltar num pedido antigo. */
export type SearchableOrder = Pick<Order, "number" | "buyer" | "address"> &
  Partial<Pick<Order, "lines" | "trackingCode" | "notes">>;

// O texto de busca de cada pedido, sem acento, guardado pelo objeto: a lista refeita traz
// objetos novos, e cada tecla só compara.
const orderTexts = new WeakMap<SearchableOrder, string>();

function orderText(o: SearchableOrder): string {
  let text = orderTexts.get(o);
  if (text === undefined) {
    const lines = (o.lines ?? []).map((l) => l.name).join(" ");
    text = plain(`${o.buyer.name} ${o.address.recipient ?? ""} ${lines} ${o.trackingCode ?? ""} ${o.notes ?? ""}`);
    orderTexts.set(o, text);
  }
  return text;
}

/**
 * A busca "Buscar nº, nome, CEP, produto ou rastreio".
 * - Só números: o nº do pedido inteiro ("12" ou "#12"), ou o começo do CEP a partir de 5 dígitos.
 * - Texto: sem acento e palavra por palavra, em qualquer ordem, no nome de quem comprou ou de
 *   quem recebe, nos produtos, no rastreio e na nota do pedido (G1259: antes, só nos nomes).
 * Vazia: todos.
 */
export function matchesSearch(o: SearchableOrder, query: string): boolean {
  const q = plain(query).trim().replace(/^#\s*/, "");
  if (!q) {
    return true;
  }
  if (/^[\d\s.-]+$/.test(q)) {
    const digits = q.replace(/\D/g, "");
    if (String(o.number) === digits) {
      return true;
    }
    return digits.length >= 5 && (o.address.cep ?? "").replace(/\D/g, "").startsWith(digits);
  }
  return hasWords(orderText(o), q.split(/\s+/));
}

/** "Novo" vale por 12 h, no máximo: pedido de dias atrás não é novo só porque ninguém abriu a lista. */
const NEW_FOR_MS = 12 * 60 * 60 * 1000;

/** Com mais que isso, um aviso só acima da lista, no lugar do selo em cada linha. */
export const NEW_BADGES_MAX = 5;

export interface NewOrders {
  /** Os pedidos novos: pagos depois da última vez que a lista foi vista e nas últimas 12 h. */
  ids: Set<string>;
  /** Desde quando conta, em ms. */
  from: number;
  /** Selo em cada linha (até 5 novos) ou um aviso só. */
  badges: boolean;
}

export function newOrders(orders: Pick<Order, "id" | "status" | "paidAt">[], since: number, now: number): NewOrders {
  const from = Math.max(since, now - NEW_FOR_MS);
  const ids = new Set(
    orders.filter((o) => o.status === "paid" && Date.parse(o.paidAt) > from).map((o) => o.id),
  );
  return { ids, from, badges: ids.size <= NEW_BADGES_MAX };
}

const storeDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" });
const storeTime = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** "8 pedidos novos desde 07h00", ou "desde ontem, 21h30" quando começa no dia anterior. */
export function newOrdersLine(count: number, from: number, now: number): string {
  const time = storeTime.format(new Date(from)).replace(":", "h");
  const day = storeDay.format(new Date(from)) === storeDay.format(new Date(now)) ? "" : "ontem, ";
  return `${count} ${count === 1 ? "pedido novo" : "pedidos novos"} desde ${day}${time}`;
}
