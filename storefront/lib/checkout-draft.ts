// Lote 159 (G512): no passo 3, dentro do Instagram ou do Facebook, ABRIR NO
// NAVEGADOR grava no servidor o que a pessoa preencheu e leva para o navegador de
// fora só o carrinho e um código de uso único, que vale 30 minutos. Lá fora, o
// checkout troca o código pelos dados e abre no passo Pagamento, com Cartão marcado.
//
// - Nada pessoal no link: o código vai depois do "#", que o navegador não manda ao
//   servidor; o script do começo da página tira o código da barra antes de o GA e
//   o Pixel lerem o endereço.
// - O rascunho não leva preço, cupom nem nada do Mercado Pago: o frete é cotado de
//   novo lá fora, e o preço sai do catálogo.
// - Se a troca falhar (vencido, usado, servidor reiniciado), o checkout abre no
//   passo 1 com o carrinho, como no #219.
import type { Address, Buyer } from "@/lib/checkout";
import { encodeCart, MAX_LINK_LINES, type CartRef } from "@/lib/inapp";

export const DRAFT_VERSION = 1;
/** Chave do código no pedaço depois do "#": `#r=<código>`. */
export const DRAFT_HASH_KEY = "r";
/** Parâmetro do app de onde a pessoa saiu: `de=instagram`. */
export const EXIT_PARAM = "de";
/** Quanto o botão espera o servidor gravar antes de sair só com o carrinho. */
export const DRAFT_SAVE_TIMEOUT_MS = 2500;
/** O servidor recusa acima disso (413). */
export const DRAFT_MAX_BYTES = 16 * 1024;

const CODE_RE = /^[A-Za-z0-9_-]{43}$/;
const MAX_QTY = 99;

// Lote 258 B1: "vault" é o "Guardar no meu cofre"; lá fora ele só volta se a cotação oferecer.
export type DraftMode = "ship" | "pickup" | "join" | "vault";
export type DraftAddress = Address & { recipient: string };

export interface CheckoutDraft {
  v: typeof DRAFT_VERSION;
  lines: CartRef[];
  buyer: Buyer;
  mode: DraftMode;
  address: DraftAddress;
  serviceID: number;
  joinOrder: string;
}

/** App de onde a pessoa saiu, sem nada pessoal. */
export type ExitApp = "instagram" | "facebook" | "outro";

export function exitApp(raw: unknown): ExitApp | null {
  if (typeof raw !== "string" || raw === "") {
    return null;
  }
  return raw === "instagram" || raw === "facebook" ? raw : "outro";
}

export function isDraftCode(s: unknown): s is string {
  return typeof s === "string" && CODE_RE.test(s);
}

function text(v: unknown, max: number): string {
  return typeof v === "string" ? v.slice(0, max) : "";
}

function obj(v: unknown): Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

/** As linhas do carrinho como o rascunho as guarda: SKU cortado em 80, quantidade e número de linhas no limite. */
export function draftLines(raw: unknown): CartRef[] {
  const lines: CartRef[] = [];
  for (const item of Array.isArray(raw) ? raw.slice(0, MAX_LINK_LINES) : []) {
    const l = obj(item);
    const sku = text(l.sku, 80);
    const qty = typeof l.qty === "number" && Number.isInteger(l.qty) ? l.qty : 0;
    if (sku && qty > 0) {
      lines.push({ sku, qty: Math.min(qty, MAX_QTY) });
    }
  }
  return lines;
}

/**
 * Só os campos combinados com o servidor (#220), cortados no tamanho. Qualquer
 * outra coisa (preço, cupom, dado do Mercado Pago) fica de fora. Nulo quando não
 * sobra carrinho.
 */
export function cleanDraft(raw: unknown): CheckoutDraft | null {
  const d = obj(raw);
  if (d.v !== DRAFT_VERSION) {
    return null;
  }
  const lines = draftLines(d.lines);
  if (lines.length === 0) {
    return null;
  }
  const b = obj(d.buyer);
  const a = obj(d.address);
  const mode: DraftMode = d.mode === "pickup" || d.mode === "join" || d.mode === "vault" ? d.mode : "ship";
  const serviceID = typeof d.serviceID === "number" && Number.isInteger(d.serviceID) ? d.serviceID : 0;
  const joinOrder = typeof d.joinOrder === "string" && /^\d{1,12}$/.test(d.joinOrder) ? d.joinOrder : "";
  return {
    v: DRAFT_VERSION,
    lines,
    buyer: {
      name: text(b.name, 120),
      email: text(b.email, 160),
      phone: text(b.phone, 40),
      cpf: text(b.cpf, 20),
    },
    mode,
    address: {
      cep: text(a.cep, 9),
      street: text(a.street, 160),
      number: text(a.number, 20),
      complement: text(a.complement, 120),
      district: text(a.district, 120),
      city: text(a.city, 120),
      state: text(a.state, 2),
      recipient: text(a.recipient, 120),
    },
    serviceID,
    joinOrder,
  };
}

/**
 * Link do passo 3 com o rascunho: `/checkout?l=<carrinho>&de=<app>#r=<código>`.
 * Sem código (a gravação falhou), o mesmo link só com o carrinho.
 */
export function draftLink(origin: string, lines: CartRef[], app: ExitApp, code?: string, attribution = ""): string {
  const base = `${origin}/checkout?l=${encodeCart(lines)}&${EXIT_PARAM}=${app}${attribution}`;
  return code && isDraftCode(code) ? `${base}#${DRAFT_HASH_KEY}=${code}` : base;
}

declare global {
  interface Window {
    __collectaRascunho?: string;
  }
}

/**
 * Roda no começo do <body>, antes do GA e do Pixel: tira o `r` do "#" da barra do
 * /checkout e guarda o código só na memória da página. Assim o código nunca entra
 * no `page_location`, no histórico nem no link que a pessoa copia.
 */
export function draftBootScript(): string {
  const key = JSON.stringify(DRAFT_HASH_KEY);
  return `(function(w){try{var l=w.location;if(l.pathname!=="/checkout"||l.hash.length<2)return;var p=new URLSearchParams(l.hash.slice(1)),c=p.get(${key});if(c===null)return;p.delete(${key});var h=p.toString();w.history.replaceState(w.history.state,"",l.pathname+l.search+(h?"#"+h:""));if(${CODE_RE}.test(c))w.__collectaRascunho=c}catch(e){}})(window);`;
}

/**
 * O código que o script do começo guardou, uma vez só. Se o script não rodou, lê
 * e apaga do "#" aqui mesmo.
 */
export function takeDraftCode(w: Window = window): string | null {
  let code: string | null = w.__collectaRascunho ?? null;
  delete w.__collectaRascunho;
  const hash = w.location.hash;
  if (hash.length > 1) {
    const p = new URLSearchParams(hash.slice(1));
    const found = p.get(DRAFT_HASH_KEY);
    if (found !== null) {
      p.delete(DRAFT_HASH_KEY);
      const rest = p.toString();
      w.history.replaceState(w.history.state, "", w.location.pathname + w.location.search + (rest ? `#${rest}` : ""));
      code ??= found;
    }
  }
  return isDraftCode(code) ? code : null;
}

async function withTimeout(url: string, body: unknown, ms: number): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: ctrl.signal,
    });
  } finally {
    clearTimeout(t);
  }
}

/** Grava o rascunho e devolve o código, ou nulo (429, 413, 503, 502, demora). */
export async function saveDraft(draft: CheckoutDraft, ms = DRAFT_SAVE_TIMEOUT_MS): Promise<string | null> {
  try {
    const res = await withTimeout("/api/checkout-draft", { draft }, ms);
    if (!res.ok) {
      return null;
    }
    const data = (await res.json()) as { code?: unknown };
    return isDraftCode(data.code) ? data.code : null;
  } catch {
    return null;
  }
}

/** Troca o código pelo rascunho. Nulo em qualquer falha: o checkout fica no passo 1. */
export async function redeemDraft(code: string, ms = 8000): Promise<CheckoutDraft | null> {
  try {
    const res = await withTimeout("/api/checkout-draft/redeem", { code }, ms);
    if (!res.ok) {
      return null;
    }
    const data = (await res.json()) as { draft?: unknown };
    return cleanDraft(data.draft);
  } catch {
    return null;
  }
}

// A compra paga que veio da saída do app: a chegada marca a aba; o pedido criado
// nela guarda o app; a página do pedido põe o app no evento de compra.
const ARRIVAL_KEY = "collecta.saida-app";
const ORDER_EXIT_PREFIX = "collecta.saida-pedido.";

export function markExitArrival(app: ExitApp): void {
  try {
    sessionStorage.setItem(ARRIVAL_KEY, app);
  } catch {
    // sem armazenamento, a compra sai sem o app
  }
}

/** Chamado quando o pedido é criado: liga o pedido ao app, se a aba veio de um. */
export function rememberOrderExit(orderId: string): void {
  try {
    const app = exitApp(sessionStorage.getItem(ARRIVAL_KEY));
    if (app) {
      localStorage.setItem(ORDER_EXIT_PREFIX + orderId, app);
    }
  } catch {
    // sem armazenamento, a compra sai sem o app
  }
}

export function orderExitApp(orderId: string): ExitApp | null {
  try {
    return exitApp(localStorage.getItem(ORDER_EXIT_PREFIX + orderId));
  } catch {
    return null;
  }
}

export function forgetOrderExit(orderId: string): void {
  try {
    localStorage.removeItem(ORDER_EXIT_PREFIX + orderId);
  } catch {
    // nada a limpar
  }
}
