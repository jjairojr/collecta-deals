import { useEffect } from "react";
import { channels, type Channel } from "./ligasales";
import type { ItemKind, StatusFilter } from "./stockView";
import { followAddress } from "./unsaved";

// G1257: cada tela é montada de novo a cada troca (App), e o que estava só na memória
// se perdia: em Compras, ir ao pedido e voltar trazia a aba padrão, sem busca e sem a
// compra aberta. Agora a busca, os filtros e o item aberto ficam no endereço, ao lado de
// tab e jogo. A troca de tela (useView) leva o endereço junto, então voltar pelo menu ou
// pelo "voltar" do navegador devolve a mesma lista. Cada tela usa nomes só dela, e o que
// está no padrão não entra no endereço.

type Params = Record<string, string | null>;

// withParams devolve o endereço com as mudanças: null tira o nome, o resto fica como está.
export function withParams(search: string, changes: Params): string {
  const params = new URLSearchParams(search);
  for (const [key, value] of Object.entries(changes)) {
    if (value === null || value === "") {
      params.delete(key);
    } else {
      params.set(key, value);
    }
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

// useAddress grava o estado da tela no endereço sem criar entrada no histórico: o
// "voltar" do navegador continua indo para a tela anterior, e não para a tecla anterior.
export function useAddress(changes: Params): void {
  const text = JSON.stringify(changes);
  useEffect(() => {
    const next = withParams(window.location.search, JSON.parse(text) as Params);
    if (next !== window.location.search) {
      window.history.replaceState(window.history.state, "", next || window.location.pathname);
      followAddress();
    }
  }, [text]);
}

function oneOf<T extends string>(value: string | null, allowed: readonly T[]): T | null {
  return allowed.find((a) => a === value) ?? null;
}

function listOf<T extends string>(value: string | null, allowed: readonly T[]): T[] {
  return (value ?? "")
    .split(",")
    .map((v) => oneOf(v, allowed))
    .filter((v): v is T => v !== null);
}

function flag(on: boolean): string | null {
  return on ? "1" : null;
}

// Compras: aba, busca, status, tipos, sem entrega, sem custo, a compra aberta e o jogo.
export type PurchasesTab = "orders" | "items" | "loose";

export interface PurchasesPlace {
  // null: a aba padrão do aparelho (counterScreen.firstTab).
  tab: PurchasesTab | null;
  query: string;
  status: StatusFilter;
  kinds: ItemKind[];
  transitOnly: boolean;
  noCostOnly: boolean;
  open: string | null;
  game: string;
}

const TABS: PurchasesTab[] = ["orders", "items", "loose"];
const STATUSES: StatusFilter[] = ["holding", "sold", "all"];
const KINDS: ItemKind[] = ["single", "sealed", "accessory"];

export function readPurchasesPlace(search: string): PurchasesPlace {
  const p = new URLSearchParams(search);
  return {
    tab: oneOf(p.get("compras-aba"), TABS),
    query: p.get("compras-busca") ?? "",
    status: oneOf(p.get("compras-status"), STATUSES) ?? "holding",
    kinds: listOf(p.get("compras-tipos"), KINDS),
    transitOnly: p.get("compras-sem-entrega") === "1",
    noCostOnly: p.get("compras-sem-custo") === "1",
    open: p.get("compra") || null,
    game: p.get("jogo") || "all",
  };
}

// defaultTab: a aba com que a tela abre no aparelho, que não precisa ir para o endereço.
export function purchasesParams(place: PurchasesPlace, defaultTab: PurchasesTab): Params {
  return {
    "compras-aba": place.tab === null || place.tab === defaultTab ? null : place.tab,
    "compras-busca": place.query,
    "compras-status": place.status === "holding" ? null : place.status,
    "compras-tipos": KINDS.filter((k) => place.kinds.includes(k)).join(","),
    "compras-sem-entrega": flag(place.transitOnly),
    "compras-sem-custo": flag(place.noCostOnly),
    compra: place.open,
    jogo: place.game === "all" ? null : place.game,
  };
}

// Anúncios: a busca.
export function readStockQuery(search: string): string {
  return new URLSearchParams(search).get("anuncios-busca") ?? "";
}

export function stockParams(query: string): Params {
  return { "anuncios-busca": query };
}

// Pedidos: o filtro escolhido, a busca e o pedido aberto.
export type OrdersFilter = "all" | "paid" | "shipped" | "delivered" | "pending" | "problems" | "closed";

export interface OrdersPlace {
  // null: o filtro que a tela escolhe sozinha (A enviar, se houver pedido pago).
  filter: OrdersFilter | null;
  query: string;
  open: string | null;
}

const ORDER_FILTERS: OrdersFilter[] = ["all", "paid", "shipped", "delivered", "pending", "problems", "closed"];

export function readOrdersPlace(search: string): OrdersPlace {
  const p = new URLSearchParams(search);
  return {
    filter: oneOf(p.get("pedidos-filtro"), ORDER_FILTERS),
    query: p.get("pedidos-busca") ?? "",
    open: p.get("pedido") || null,
  };
}

export function ordersParams(place: OrdersPlace): Params {
  return { "pedidos-filtro": place.filter, "pedidos-busca": place.query, pedido: place.open };
}

// Vendas: itens ou pacotes, período, canais, baixas, sem lastro, busca e ordem.
export type SalesPeriod = 7 | 30 | 90 | 0;
export type SalesSortKey = "date" | "revenue" | "profit" | "margin";

export interface SalesPlace {
  view: "items" | "packages";
  period: SalesPeriod;
  channels: Channel[];
  hideWriteOff: boolean;
  onlySemLastro: boolean;
  query: string;
  sort: { key: SalesSortKey; dir: "asc" | "desc" };
}

const PERIODS = ["7", "30", "90", "0"] as const;
const SORT_KEYS: SalesSortKey[] = ["date", "revenue", "profit", "margin"];
const DEFAULT_SORT = "date-desc";

export function readSalesPlace(search: string): SalesPlace {
  const p = new URLSearchParams(search);
  const period = oneOf(p.get("vendas-periodo"), PERIODS);
  const picked = p.get("vendas-canais");
  const [key, dir] = (p.get("vendas-ordem") ?? DEFAULT_SORT).split("-");
  const sortKey = oneOf(key, SORT_KEYS);
  const sortDir = oneOf(dir, ["asc", "desc"] as const);
  return {
    view: p.get("vendas-visao") === "pacotes" ? "packages" : "items",
    period: period === null ? 30 : (Number(period) as SalesPeriod),
    // "nenhum" é a escolha de nenhum canal; sem o nome, todos.
    channels: picked === null ? channels : picked === "nenhum" ? [] : listOf(picked, channels),
    hideWriteOff: p.get("vendas-baixas") !== "1",
    onlySemLastro: p.get("vendas-sem-lastro") === "1",
    query: p.get("vendas-busca") ?? "",
    sort: sortKey && sortDir ? { key: sortKey, dir: sortDir } : { key: "date", dir: "desc" },
  };
}

export function salesParams(place: SalesPlace): Params {
  const all = channels.every((c) => place.channels.includes(c));
  const sort = `${place.sort.key}-${place.sort.dir}`;
  return {
    "vendas-visao": place.view === "packages" ? "pacotes" : null,
    "vendas-periodo": place.period === 30 ? null : String(place.period),
    "vendas-canais": all ? null : place.channels.length === 0 ? "nenhum" : channels.filter((c) => place.channels.includes(c)).join(","),
    "vendas-baixas": flag(!place.hideWriteOff),
    "vendas-sem-lastro": flag(place.onlySemLastro),
    "vendas-busca": place.query,
    "vendas-ordem": sort === DEFAULT_SORT ? null : sort,
  };
}
