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
// - G1170 (QA, ACEITE #626): o CPF não fica na aba, nem inteiro nem em pedaço. O campo volta
//   vazio, a volta abre nos Dados, e o rascunho antigo com CPF é lido sem erro e regravado sem ele.
//   O pedido continua indo com o CPF digitado, que só existe na tela.
import { cleanDraft, draftLines, type CheckoutDraft } from "@/lib/checkout-draft";
import type { CartRef } from "@/lib/inapp";
import { STEP_BUYER, STEP_DELIVERY } from "@/lib/checkout-steps";

export const RESUME_KEY = "collecta.checkout.v1";
export const RESUME_TTL_MS = 30 * 60 * 1000;
/** O passo mais longe que volta aberto: a Revisão tem total e GERAR PIX, e o frete é cotado antes. */
export const RESUME_MAX_STEP = 3;

export const RESUME_BACK = "Voltamos de onde você parou.";
export const RESUME_SHIPPING_CHANGED = "O valor do frete mudou. Escolha de novo a forma de envio.";
export const RESUME_QUOTE_FAILED = "Não conseguimos cotar o frete agora. Tente de novo em instantes.";
export const RESUME_CART_CHANGED = "Seu carrinho mudou. Escolha de novo a forma de envio.";
/** G966 (Designer, nota 3): a retirada que não respondeu a tempo. A pessoa nem digitou CEP. */
export const RESUME_PICKUP_FAILED = 'Não conseguimos carregar a retirada agora. Toque em "Retire na loja, grátis" de novo.';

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

/** G1170: o rascunho da aba nunca leva o CPF. */
function withoutCPF(draft: CheckoutDraft): CheckoutDraft {
  return { ...draft, buyer: { ...draft.buyer, cpf: "" } };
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
  return JSON.stringify({ ...withoutCPF(clean), reached, payment: payment === "card" ? "card" : "pix", savedAt: now });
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
  return { draft: withoutCPF(draft), reached: d.reached, payment: d.payment, savedAt };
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
  write(storage, value);
}

/** A única escrita da chave. Cheio ou bloqueado: o checkout segue, só não volta preenchido. */
function write(storage: ResumeStorage, value: string): boolean {
  try {
    storage.setItem(RESUME_KEY, value);
    return true;
  } catch {
    return false;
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
    return null;
  }
  // G1170: o rascunho gravado antes desta versão tinha o CPF. Regrava sem ele, com a mesma hora.
  // Sem conseguir regravar, apaga: o CPF não fica.
  const clean = encodeResume(found.draft, found.reached, found.payment, found.savedAt);
  if (clean !== raw && !(clean && write(storage, clean))) {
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
 * G1170: o passo que a volta da aba abre. Sem CPF (a aba não guarda mais), não passa dos Dados:
 * a pessoa digita o CPF de novo antes do Pagamento, em vez de achar o erro só no GERAR PIX.
 */
export function resumeOpens(r: Pick<CheckoutResume, "draft" | "reached">): ResumeStep {
  const step = resumeStep(r.reached);
  return step > STEP_BUYER && r.draft.buyer.cpf.trim() === "" ? STEP_BUYER : step;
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

/**
 * Como a volta terminou: a cotação nova decidiu ("same", "gone", "failed", "local"), o carrinho
 * mudou, ou a cotação por CEP ainda está no ar aos 5 s ("slow", G966).
 */
export type ResumeEnd = ResumeOutcome | "local" | "cart" | "slow";

/** O que a volta aplicada guarda para decidir no fim. */
export interface ResumeRun {
  source: "app" | "local";
  mode: string;
  cep: string;
  wanted: number;
  step: ResumeStep;
  reached: ResumeStep;
}

export interface ResumeEnding {
  /** Voltou ao passo guardado. */
  back: boolean;
  /** O passo que abre. */
  opens: ResumeStep;
  /** O passo mais longe liberado. */
  reached: ResumeStep;
  /** Retirada, juntar ou cofre que não voltou passa para o envio. */
  toShip: boolean;
  /** O aviso da volta da aba; nulo quando o aviso fica só perto do CEP (G966). */
  text: string | null;
  /** O aviso do rascunho do app quando não volta (lote 159); nulo quando volta. */
  appNotice: string | null;
}

/**
 * O fim da volta, numa função só: a cotação nova e a saída de segurança (#409) passam por
 * aqui. Não volta: abre na Entrega, a 1ª etapa.
 */
export function resumeEnding(r: ResumeRun, outcome: ResumeEnd, price: string | null): ResumeEnding {
  const back = outcome === "same" || outcome === "local";
  const opens: ResumeStep = back ? r.step : STEP_DELIVERY;
  // G966 (Designer, nota 3): o rascunho com retirada fala da retirada, não do frete.
  const failedText = r.mode === "pickup" ? RESUME_PICKUP_FAILED : RESUME_QUOTE_FAILED;
  const text =
    outcome === "slow"
      ? // G966 (Designer, nota 1): o topo não repete "O frete está demorando.". Um aviso só, perto do CEP.
        null
      : outcome === "same"
      ? resumeShippingNote(price)
      : outcome === "local"
        ? RESUME_BACK
        : outcome === "cart"
          ? RESUME_CART_CHANGED
          : outcome === "failed"
            ? failedText
            : r.mode === "ship" && (!r.cep || r.wanted <= 0)
              ? RESUME_BACK
              : RESUME_SHIPPING_CHANGED;
  return {
    back,
    opens,
    // O rascunho do app guarda o passo alcançado de antes (lote 159); o da aba volta à Entrega.
    reached: back || r.source === "app" ? r.reached : STEP_DELIVERY,
    toShip: !back && r.mode !== "ship",
    text,
    appNotice: back || outcome === "slow" ? null : outcome === "failed" ? failedText : RESUME_SHIPPING_CHANGED,
  };
}

/**
 * G966: a saída de segurança com a cotação por CEP ainda no ar não diz que falhou. A linha
 * "O frete está demorando." aparece perto do CEP, e o topo fica sem aviso.
 * G970 (Designer, rodada #459, nota 2): a retirada ainda no ar também não. Antes o erro aparecia
 * aos 5 s e sumia aos 7 s, no pulo para Pagamento. Agora a tela fica na Entrega sem aviso, e a
 * resposta, quando chega, termina a volta como se fosse na hora: "local" volta marcada; "failed"
 * e "gone" mostram o aviso de sempre, agora que ele é verdade (latePickupTakes decide se vale).
 */
export function giveUpOutcome(mode: string, quoting: boolean): "slow" | "failed" {
  return mode === "pickup" || (mode === "ship" && quoting) ? "slow" : "failed";
}

/**
 * G966 (Designer, nota 3): a retirada que chega depois dos 5 s volta marcada só se a pessoa não
 * tocou em nada, não digitou CEP e não escolheu outra coisa. A escolha dela vale mais.
 */
export function latePickupTakes(t: {
  touched: boolean;
  mode: string;
  cepNow: string;
  cepThen: string;
  carrierID: number | null;
}): boolean {
  return !t.touched && t.mode === "ship" && t.cepNow === t.cepThen && t.carrierID === null;
}

/**
 * #409 (saída de segurança do CEO, desenho do Designer): a volta tem 5 s para decidir. Passou
 * disso, por qualquer motivo (cotação presa, falta de estoque que não muda o carrinho, troca
 * lenta do código do app), o CONTINUAR solta e a pessoa fica na Entrega.
 */
export const RESUME_GIVE_UP_MS = 5000;

export interface ResumeTimers {
  set: (fn: () => void, ms: number) => unknown;
  clear: (id: unknown) => void;
}

const realTimers: ResumeTimers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};

/** Liga o relógio da volta e devolve o "desliga". O onGiveUp roda no máximo uma vez. */
export function resumeGuard(onGiveUp: () => void, ms = RESUME_GIVE_UP_MS, timers: ResumeTimers = realTimers): () => void {
  const id = timers.set(onGiveUp, ms);
  return () => timers.clear(id);
}

/**
 * G972 (ACEITE-459, observação 2): o aviso da retirada que falhou sai quando a pessoa muda o CEP.
 * Ela já foi para o envio, e a lista do CEP novo aparece. O aviso do frete (RESUME_QUOTE_FAILED)
 * fica com outro CEP, como a design.md pede (ponto 4).
 */
export function noteAfterCEPChange<T extends { text: string }>(n: T | null): T | null {
  return n?.text === RESUME_PICKUP_FAILED ? null : n;
}
