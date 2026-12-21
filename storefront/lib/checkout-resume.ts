// Lote 293 (G873 + G885): recarregar o checkout volta de onde a pessoa parou.
//
// Spec do Designer (review/design.md, "Rodada (21/12 ~14h45)") e condições (a)-(e) do CEO:
// - (a) Uma chave só, `collecta.checkout.v1`, no sessionStorage: morre com a aba. Validade de
//   30 min, conferida na leitura. Apagada quando o pedido é criado, quando o carrinho fica
//   vazio (lib/cart.tsx) e quando a validade passa.
// - (b) Nada daqui vai para evento, console, URL ou log. O evento de "voltou" leva só o passo.
// - (c) Nada em localStorage, cookie ou IndexedDB.
// - (d) JSON quebrado ou de outra versão é apagado sem erro, e o checkout abre limpo.
// - (e) Só os campos do rascunho do app (cleanDraft) mais passo, "pix"/"card" e a hora.
//   Nenhum preço, total, cupom, frete em reais nem id de pedido entra ou sai. O frete é
//   sempre cotado de novo.
import { cleanDraft, draftLines, type CheckoutDraft } from "@/lib/checkout-draft";
import type { CartRef } from "@/lib/inapp";

export const RESUME_KEY = "collecta.checkout.v1";
export const RESUME_TTL_MS = 30 * 60 * 1000;
/** O passo mais longe que volta aberto: a Revisão tem total e GERAR PIX, e o frete é cotado antes. */
export const RESUME_MAX_STEP = 3;

export const RESUME_BACK = "Voltamos de onde você parou.";
export const RESUME_SHIPPING_CHANGED = "O valor do frete mudou. Escolha de novo a forma de envio.";
export const RESUME_QUOTE_FAILED = "Não conseguimos cotar o frete agora. Tente de novo em instantes.";
export const RESUME_CART_CHANGED = "Seu carrinho mudou. Escolha de novo a forma de envio.";

export type ResumeStep = 1 | 2 | 3 | 4;
export type ResumePayment = "pix" | "card";

export interface CheckoutResume {
  draft: CheckoutDraft;
  reached: ResumeStep;
  payment: ResumePayment;
  savedAt: number;
}

/** O pedaço do sessionStorage que usamos: deixa o teste trocar por um objeto. */
export type ResumeStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function session(): ResumeStorage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

function isStep(v: unknown): v is ResumeStep {
  return v === 1 || v === 2 || v === 3 || v === 4;
}

/**
 * O que fica gravado: o mesmo formato do rascunho do app, mais `reached`, `payment` e `savedAt`.
 * Passa pelo cleanDraft, então só saem os campos da lista.
 */
export function encodeResume(draft: CheckoutDraft, reached: ResumeStep, payment: ResumePayment, now: number): string | null {
  const clean = cleanDraft(draft);
  if (!clean) {
    return null;
  }
  return JSON.stringify({ ...clean, reached, payment: payment === "card" ? "card" : "pix", savedAt: now });
}

/**
 * Lê o que foi gravado. Nulo para qualquer coisa fora do combinado: JSON quebrado, outra
 * versão, passo ou pagamento estranho, hora no futuro ou validade vencida. Nunca lança erro.
 */
export function parseResume(raw: string | null, now: number): CheckoutResume | null {
  if (!raw) {
    return null;
  }
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    return null;
  }
  const d = data as Record<string, unknown>;
  const draft = cleanDraft(d);
  if (!draft || !isStep(d.reached) || (d.payment !== "pix" && d.payment !== "card")) {
    return null;
  }
  const savedAt = d.savedAt;
  if (typeof savedAt !== "number" || !Number.isFinite(savedAt) || savedAt > now || now - savedAt > RESUME_TTL_MS) {
    return null;
  }
  return { draft, reached: d.reached, payment: d.payment, savedAt };
}

/** Grava. Sem armazenamento (aba anônima cheia, bloqueio), segue sem guardar. */
export function saveResume(
  draft: CheckoutDraft,
  reached: ResumeStep,
  payment: ResumePayment,
  now = Date.now(),
  storage: ResumeStorage | null = session(),
): void {
  const value = encodeResume(draft, reached, payment, now);
  if (!storage || !value) {
    return;
  }
  try {
    storage.setItem(RESUME_KEY, value);
  } catch {
    // cheio ou bloqueado: o checkout segue, só não volta preenchido
  }
}

/** Apaga a chave: pedido criado, carrinho vazio, validade vencida ou conteúdo inválido. */
export function forgetResume(storage: ResumeStorage | null = session()): void {
  try {
    storage?.removeItem(RESUME_KEY);
  } catch {
    // nada a apagar
  }
}

/** Lê e confere. O que não vale mais é apagado na hora (validade vencida, JSON quebrado, versão). */
export function loadResume(now = Date.now(), storage: ResumeStorage | null = session()): CheckoutResume | null {
  if (!storage) {
    return null;
  }
  let raw: string | null = null;
  try {
    raw = storage.getItem(RESUME_KEY);
  } catch {
    return null;
  }
  if (raw === null) {
    return null;
  }
  const found = parseResume(raw, now);
  if (!found) {
    forgetResume(storage);
  }
  return found;
}

/** Tem o que devolver? Um checkout ainda em branco no passo 1 não ganha aviso. */
export function resumeWorthIt(r: CheckoutResume): boolean {
  const { buyer, address } = r.draft;
  return r.reached > 1 || [buyer.name, buyer.email, buyer.phone, buyer.cpf, address.cep].some((v) => v.trim() !== "");
}

/** O passo que abre: o mais longe alcançado, no máximo o Pagamento. */
export function resumeStep(reached: ResumeStep): ResumeStep {
  return reached > RESUME_MAX_STEP ? RESUME_MAX_STEP : reached;
}

/**
 * O carrinho de agora é o mesmo de quando gravou? Mesmos itens e quantidades, em qualquer
 * ordem. Os dois lados passam pelo mesmo corte do rascunho: o SKU guardado tem no máximo 80
 * caracteres, e sem isso um SKU longo nunca batia (#409, QA).
 */
export function sameCart(saved: readonly CartRef[], now: readonly CartRef[]): boolean {
  const key = (lines: readonly CartRef[]) =>
    draftLines(lines)
      .map((l) => `${l.sku}\n${l.qty}`)
      .sort()
      .join("\n\n");
  return key(saved) === key(now);
}

export type ResumeOutcome = "same" | "gone" | "failed";

/** Depois da cotação nova: a forma de envio guardada voltou, sumiu, ou a cotação falhou. */
export function shippingOutcome(wanted: number, failed: boolean, carriers: readonly { serviceID: number }[]): ResumeOutcome {
  if (failed) {
    return "failed";
  }
  return wanted > 0 && carriers.some((s) => s.serviceID === wanted) ? "same" : "gone";
}

/**
 * A cotação da loja (retirada, juntar, cofre) que decide a volta é a que começou depois do
 * rascunho e já terminou. A de antes, ou a que ainda está no ar, não decide nada (#409, CEO b).
 */
export function freshQuote(run: number, after: number, done: number): boolean {
  return run > after && done === run;
}

/**
 * Retirada, juntar ou cofre na volta: só volta se a cotação nova do servidor trouxe a opção.
 * Sem ela, a pessoa vai para a Entrega (#409, CEO b: sem o `joinOption` novo, nada de "juntar").
 */
export function localOutcome(option: { serviceID: number } | null, failed: boolean): "local" | "failed" | "gone" {
  if (option) {
    return "local";
  }
  return failed ? "failed" : "gone";
}

/** O aviso da volta com a cotação nova. Frete grátis diz grátis, nunca "R$ 0,00". */
export function resumeShippingNote(priceText: string | null): string {
  return priceText ? `${RESUME_BACK} Frete cotado de novo: ${priceText}.` : `${RESUME_BACK} Frete cotado de novo: grátis.`;
}
