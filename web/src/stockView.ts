import type { PurchaseItem } from "./api";
import type { Look } from "./useWrite";

// Acessório é de um estoque só, para todos os jogos: o servidor o guarda pelo tipo.
export const ACCESSORIES = "acessorios";

export type ItemKind = "single" | "sealed" | "accessory";

// Vender não tira o item da compra, então o status é um filtro e não outra tela.
export type StatusFilter = "holding" | "sold" | "all";

// O que está ligado em cima da lista de Estoque e Compras. q já vem sem espaço e em minúscula.
export interface StockFilter {
  q: string;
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

export function matchesItem(item: Listed, q: string): boolean {
  if (!q) {
    return true;
  }
  return `${item.name} ${item.number} ${item.set} ${item.store ?? ""} ${item.gameName}`
    .toLowerCase()
    .includes(q);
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
  return matchesItem(item, f.q);
}

// Compra sem item só aparece sem busca e sem filtro de item. O status não a esconde.
export function showsEmptyOrder(f: StockFilter): boolean {
  return !f.q && f.game === "all" && f.kinds.size === 0 && !f.transitOnly && !f.noCostOnly;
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
