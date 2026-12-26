import type { PurchaseItem } from "./api";
import { hasWords, plain, searchWords } from "./search";
import type { Look } from "./useWrite";

// Acessório é de um estoque só, para todos os jogos: o servidor o guarda pelo tipo.
export const ACCESSORIES = "acessorios";

export type ItemKind = "single" | "sealed" | "accessory";

// Vender não tira o item da compra, então o status é um filtro e não outra tela.
export type StatusFilter = "holding" | "sold" | "all";

// O que está ligado em cima da lista de Estoque e Compras. q já vem sem espaço nas pontas.
export interface StockFilter {
  q: string;
  // As palavras de q já sem acento, calculadas uma vez por tecla. Sem elas, keepItem
  // calcula de q (G1236).
  words?: string[];
  game: string;
  kinds: ReadonlySet<ItemKind>;
  status: StatusFilter;
  transitOnly: boolean;
  noCostOnly: boolean;
}

export type Listed = Pick<PurchaseItem, "name" | "number" | "set" | "game" | "gameName" | "buyBRL" | "realized"> &
  Partial<Pick<PurchaseItem, "kind" | "store" | "delivered" | "writeOff">>;

export function kindOf(item: Pick<Listed, "kind">): ItemKind {
  return item.kind === "sealed" ? "sealed" : item.kind === "accessory" ? "accessory" : "single";
}

export function noCost(item: Pick<Listed, "buyBRL" | "writeOff">): boolean {
  return item.buyBRL === 0 && !item.writeOff;
}

// O texto de busca de cada item, sem acento, guardado pelo próprio objeto. A leitura
// da lista traz objetos novos, então o texto é refeito só quando a lista muda, e não a
// cada tecla (G1236).
const itemTexts = new WeakMap<Listed, string>();

export function itemText(item: Listed): string {
  let text = itemTexts.get(item);
  if (text === undefined) {
    text = plain(`${item.name} ${item.number} ${item.set} ${item.store ?? ""} ${item.gameName}`);
    itemTexts.set(item, text);
  }
  return text;
}

// primeItemTexts deixa o texto de busca pronto na carga da lista.
export function primeItemTexts(items: Iterable<Listed>): void {
  for (const item of items) {
    itemText(item);
  }
}

export function matchesItem(item: Listed, q: string, words = searchWords(q)): boolean {
  return hasWords(itemText(item), words);
}

export function keepItem(item: Listed, f: StockFilter): boolean {
  if (f.game !== "all" && item.game !== f.game) {
    return false;
  }
  if (f.kinds.size > 0 && !f.kinds.has(kindOf(item))) {
    return false;
  }
  if (f.status === "holding" && item.realized) {
    return false;
  }
  if (f.status === "sold" && !item.realized) {
    return false;
  }
  if (f.transitOnly && (item.realized || item.delivered)) {
    return false;
  }
  if (f.noCostOnly && !noCost(item)) {
    return false;
  }
  return matchesItem(item, f.q, f.words);
}

// Compra sem item só aparece sem busca e sem filtro de item. O status não a esconde.
export function showsEmptyOrder(f: StockFilter): boolean {
  return !f.q && f.game === "all" && f.kinds.size === 0 && !f.transitOnly && !f.noCostOnly;
}

// A compra como a busca a lê: vendedor, nota e data.
export interface OrderFields {
  store?: string;
  notes?: string;
  date: string;
}

// A data da compra só casa com a busca que tem separador: "20/12", "20/12/2026" ou
// "2026-12-20" (ACEITE-681). Número solto, como "025" ou "12", nunca casa com a data e
// continua filtrando por item, como antes do G1255: no texto, "025" achava "2025".
function dateWord(word: string): string | null {
  const br = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/.exec(word);
  if (br) {
    const dm = `${br[2].padStart(2, "0")}-${br[1].padStart(2, "0")}`;
    return br[3] ? `${br[3]}-${dm}` : dm;
  }
  return /^\d{4}-\d{2}-\d{2}$/.test(word) ? word : null;
}

// ownWord: a palavra bate na compra. A de data compara a data inteira, dia e mês (e o ano,
// se veio); a outra procura no vendedor e na nota.
function ownWord(order: OrderFields, text: string, word: string): boolean {
  const date = dateWord(word);
  if (date === null) {
    return text.includes(word);
  }
  return date.length === 5 ? order.date.slice(5) === date : order.date === date;
}

// O texto de busca de cada compra, sem acento, guardado pelo objeto como o dos itens (G1236).
// Só o vendedor e a nota: a data casa à parte, em ownWord.
const orderTexts = new WeakMap<OrderFields, string>();

export function orderText(order: OrderFields): string {
  let text = orderTexts.get(order);
  if (text === undefined) {
    text = plain(`${order.store ?? ""} ${order.notes ?? ""}`);
    orderTexts.set(order, text);
  }
  return text;
}

// orderItems: os itens que a compra mostra com o filtro, ou null quando ela sai da lista.
// A busca que bate na própria compra (vendedor, nota ou data) mostra a compra com os
// itens que passam nos outros filtros (G1255). Antes a compra sumia: nenhum item tem a
// data ou a nota da compra no texto dele. Achada assim, a compra sem item nos outros
// filtros continua fora, como já era com o vendedor; só a compra ainda vazia aparece.
export function orderItems<T extends Listed>(order: OrderFields & { items: T[] }, f: StockFilter): T[] | null {
  const text = f.q !== "" ? orderText(order) : "";
  const own = f.q !== "" && (f.words ?? searchWords(f.q)).every((word) => ownWord(order, text, word));
  if (!own) {
    const items = order.items.filter((it) => keepItem(it, f));
    return items.length > 0 || showsEmptyOrder(f) ? items : null;
  }
  const others: StockFilter = { ...f, q: "", words: [] };
  const items = order.items.filter((it) => keepItem(it, others));
  return items.length > 0 || (order.items.length === 0 && showsEmptyOrder(others)) ? items : null;
}

// foundElsewhere: com busca e nenhuma compra na lista, quantas o outro status mostraria.
// Compra toda vendida some de Em estoque, o filtro com que a tela abre, e a dica falava
// só da busca e do jogo (G1256). Em Todos não há outro status a sugerir.
export function foundElsewhere(
  orders: (OrderFields & { items: Listed[] })[],
  f: StockFilter,
): { status: StatusFilter; count: number } | null {
  if (!f.q || f.status === "all") {
    return null;
  }
  const status: StatusFilter = f.status === "holding" ? "sold" : "holding";
  const count = orders.filter((o) => orderItems(o, { ...f, status }) !== null).length;
  return count > 0 ? { status, count } : null;
}

// O item enviado, como a lista o mostraria, e a compra dele. "": avulso.
export interface SentItem {
  item: Listed;
  order: string;
}

// Onde o formulário está aberto. Uma compra aberta só mostra os itens dela.
export type StockPlace = { tab: "order"; id: string } | { tab: "items" | "loose" };

// itemLook diz onde conferir o item enviado quando a lista da tela não o mostra.
export function itemLook(
  { item, order }: SentItem,
  place: StockPlace,
  filter: StockFilter,
  // Quantos da mesma categoria a lista tem e até quantos ela mostra.
  room: { listed: number; limit: number },
  go: { clear: () => void; items: () => void },
): Look | null {
  if (place.tab === "order" && place.id !== order) {
    return { text: order ? "Confira também na outra compra." : "Confira também em Avulsos." };
  }
  if (place.tab === "loose" && order) {
    return { text: "Confira também em Itens.", go: go.items };
  }
  if (!keepItem(item, filter)) {
    return { text: "Confira sem o filtro.", go: go.clear };
  }
  return place.tab !== "order" && room.listed > room.limit
    ? { text: "Esta lista mostra só uma parte: busque pelo nome e confira." }
    : null;
}
