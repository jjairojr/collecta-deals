import type { PurchaseItem } from "./api";
import { hasGtin } from "./gtin";
import { finds } from "./search";
import type { Look } from "./useWrite";

// Acessório é de um estoque só, para todos os jogos: o servidor o guarda pelo tipo.
export const ACCESSORIES = "acessorios";

export type ItemKind = "single" | "sealed" | "accessory";

// Vender não tira o item da compra, então o status é um filtro e não outra tela.
export type StatusFilter = "holding" | "sold" | "all";

// O que está ligado em cima da lista de Estoque e Compras. q já vem sem espaço nas pontas.
export interface StockFilter {
  q: string;
  game: string;
  kinds: ReadonlySet<ItemKind>;
  status: StatusFilter;
  transitOnly: boolean;
  noCostOnly: boolean;
  // G1013: só os selados cujo produto não tem código de barras que confere.
  noGtinOnly: boolean;
  // Os produtos que já têm código (codedProducts). Sem ele, nenhum tem.
  coded?: ReadonlySet<string>;
}

export type Listed = Pick<PurchaseItem, "name" | "number" | "set" | "game" | "gameName" | "buyBRL" | "realized"> &
  Partial<Pick<PurchaseItem, "kind" | "store" | "delivered" | "writeOff" | "variant" | "condition" | "gtin">>;

export function kindOf(item: Pick<Listed, "kind">): ItemKind {
  return item.kind === "sealed" ? "sealed" : item.kind === "accessory" ? "accessory" : "single";
}

export function noCost(item: Pick<Listed, "buyBRL" | "writeOff">): boolean {
  return item.buyBRL === 0 && !item.writeOff;
}

// G1013: o código de barras é do produto, não do lote. O mesmo produto é a mesma
// chave com que o servidor junta os lotes para o site e o feed (internal/trades/sku.go):
// tipo, jogo, nome, número, versão e estado, em texto exato.
type Product = Pick<Listed, "kind" | "game" | "name" | "number" | "variant" | "condition">;
const exact = (s = "") => s.toLowerCase().split(/\s+/).filter(Boolean).join(" ");

export function productKey(item: Product): string {
  return [kindOf(item), ...[item.game, item.name, item.number, item.variant, item.condition].map((v) => exact(v))].join("|");
}

// Os produtos com algum lote de código que confere, vendido ou não: a reposição
// herda o código do lote anterior. Código que não confere conta como sem código.
export function codedProducts(stock: readonly (Product & Pick<Listed, "gtin">)[]): Set<string> {
  return new Set(stock.filter((t) => hasGtin(t.gtin)).map(productKey));
}

// Selado sem código de barras no produto. Acessório tem o campo, mas fica fora do
// selo, do chip e do aviso. Carta não tem código.
export function lacksGtin(item: Product, coded: ReadonlySet<string> | undefined): boolean {
  return kindOf(item) === "sealed" && !(coded?.has(productKey(item)) ?? false);
}

// A conta do chip e do aviso: por produto, não por lote (é o que o feed manda).
// Respeita o filtro de status como o "Sem custo".
export function missingGtin(
  stock: readonly (Product & Pick<Listed, "realized">)[],
  coded: ReadonlySet<string>,
  status: StatusFilter,
): number {
  const products = new Set<string>();
  for (const t of stock) {
    if (lacksGtin(t, coded) && (status === "all" || (status === "sold") === t.realized)) {
      products.add(productKey(t));
    }
  }
  return products.size;
}

export function matchesItem(item: Listed, q: string): boolean {
  return finds(`${item.name} ${item.number} ${item.set} ${item.store ?? ""} ${item.gameName}`, q);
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
  if (f.noGtinOnly && !lacksGtin(item, f.coded)) {
    return false;
  }
  return matchesItem(item, f.q);
}

// Compra sem item só aparece sem busca e sem filtro de item. O status não a esconde.
export function showsEmptyOrder(f: StockFilter): boolean {
  return !f.q && f.game === "all" && f.kinds.size === 0 && !f.transitOnly && !f.noCostOnly && !f.noGtinOnly;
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
