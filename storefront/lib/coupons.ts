import { brl } from "@/lib/format";
import { unitPriceFor, type PaymentMethod } from "@/lib/payment";
import { unitCount } from "@/lib/units";

export const REFERRAL_MIN_ORDER_CENTS = 10000;

export interface CheckoutCoupon {
  id: string;
  code: string;
  valueCents: number;
  minOrderCents: number;
}

export function couponsApplicable(
  available: number,
  totalCents: number,
  minOrderCents = REFERRAL_MIN_ORDER_CENTS,
): number {
  if (available <= 0 || minOrderCents <= 0) {
    return 0;
  }
  return Math.min(available, Math.floor(totalCents / minOrderCents));
}

export interface PromoCoupon {
  code: string;
  /** "fixed" desconta valueCents; "percent", percentBps. Igual ao painel. */
  kind: "percent" | "fixed";
  percentBps: number;
  valueCents: number;
  /** Lote 177: 0 vale para a loja toda; > 0, só para as novidades (primeiro cadastro há menos de N horas). */
  novidadesHoras: number;
  /** Os SKUs do carrinho que o servidor deu como elegíveis (/api/promos/check com as linhas). */
  eligibleSkus: string[];
}

/** Lote 177 (T3 do Designer): a recusa quando nenhum item do carrinho é novidade. */
export const NOVIDADES_REFUSAL = "Esse cupom vale só para as novidades, e o carrinho não tem nenhuma";

/** As linhas que vão ao /api/promos/check: só o SKU e a quantidade, como o pedido manda. */
export function promoCheckLines(lines: readonly { sku: string; qty: number }[]): { sku: string; qty: number }[] {
  return lines.map((l) => ({ sku: l.sku, qty: l.qty }));
}

/** A resposta de /api/cupom vira cupom, ou null se não trouxer um desconto válido. */
export function promoFrom(data: Partial<PromoCoupon>): PromoCoupon | null {
  const { code, percentBps = 0, valueCents = 0 } = data;
  const kind = data.kind === "fixed" ? "fixed" : "percent";
  if (!code || !((kind === "fixed" ? valueCents : percentBps) > 0)) {
    return null;
  }
  const hours = data.novidadesHoras;
  const novidadesHoras = typeof hours === "number" && Number.isFinite(hours) && hours > 0 ? hours : 0;
  const eligibleSkus = Array.isArray(data.eligibleSkus)
    ? data.eligibleSkus.filter((s): s is string => typeof s === "string")
    : [];
  return { code, kind, percentBps, valueCents, novidadesHoras, eligibleSkus };
}

/** O cupom vale para esta linha. Cupom da loja toda (novidadesHoras 0) vale para todas, como antes. */
export function promoAppliesTo(promo: PromoCoupon, sku: string): boolean {
  return promo.novidadesHoras <= 0 || promo.eligibleSkus.includes(sku);
}

/**
 * A soma das linhas em que o cupom vale, no preço do pagamento (Pix no Pix, cartão no cartão).
 * É sobre ela que promoDiscountCents faz a conta, uma vez, como o servidor.
 */
export function promoItemsCents(
  lines: readonly { sku: string; qty: number; price: number; cardPrice?: number }[],
  promo: PromoCoupon,
  method: PaymentMethod,
): number {
  return lines.reduce((sum, l) => (promoAppliesTo(promo, l.sku) ? sum + unitPriceFor(l, method) * l.qty : sum), 0);
}

/** Os SKUs que a tela mostra com desconto: vão no pedido como promoSkus. */
export function promoSkusIn(lines: readonly { sku: string }[], promo: PromoCoupon): string[] {
  return lines.filter((l) => promoAppliesTo(promo, l.sku)).map((l) => l.sku);
}

/** Embaixo de cada linha com desconto (T2). Só no cupom de novidades. */
export function promoLineNote(promo: PromoCoupon, sku: string): string | null {
  if (promo.novidadesHoras <= 0 || !promo.eligibleSkus.includes(sku)) {
    return null;
  }
  return promo.kind === "fixed" ? "novidade, com desconto do cupom" : `novidade, com ${promo.percentBps / 100}% do cupom`;
}

/** Embaixo do cupom (T2): "Desconto em 2 dos 6 itens: só nas novidades." Conta unidades. Some quando todos valem. */
export function promoUnitsNote(lines: readonly { sku: string; qty: number }[], promo: PromoCoupon): string | null {
  if (promo.novidadesHoras <= 0) {
    return null;
  }
  const total = unitCount(lines);
  const eligible = unitCount(lines.filter((l) => promo.eligibleSkus.includes(l.sku)));
  if (eligible === 0 || eligible >= total) {
    return null;
  }
  return `Desconto em ${eligible} dos ${total} itens: só nas novidades.`;
}

/**
 * T4: o pedido voltou com promo_changed. Diz em quantas unidades o desconto acabou
 * ("O desconto de novidade acabou para 1 item. O total foi atualizado.").
 */
export function promoChangedNote(
  lines: readonly { sku: string; qty: number }[],
  before: readonly string[],
  after: readonly string[],
): string {
  const lost = unitCount(lines.filter((l) => before.includes(l.sku) && !after.includes(l.sku)));
  if (lost === 0) {
    return "O desconto do cupom mudou. O total foi atualizado.";
  }
  return `O desconto de novidade acabou para ${lost === 1 ? "1 item" : `${lost} itens`}. O total foi atualizado.`;
}

/** A mesma conta do servidor (internal/promos/promos.go, DiscountCents). */
export function promoDiscountCents(itemsCents: number, promo: PromoCoupon): number {
  if (promo.kind === "fixed") {
    return Math.min(promo.valueCents, itemsCents);
  }
  return Math.floor((itemsCents * promo.percentBps) / 10000);
}

export function promoLabel(promo: PromoCoupon): string {
  const where = promo.novidadesHoras > 0 ? "nas novidades" : "nos itens";
  return promo.kind === "fixed" ? `${brl(promo.valueCents)} ${where}` : `${promo.percentBps / 100}% ${where}`;
}

// G1176: no coupon_invalid, o servidor manda o texto da tela (message) e o rótulo da medição
// (reason) separados. Assim um texto novo não quebra a série do coupon_error. Sem reason
// (servidor antigo), o rótulo é o próprio texto, como antes.
export const PROMO_REFUSAL = "Esse cupom não pôde ser aplicado.";
export const PROMO_SESSION_EXPIRED = "Sua sessão expirou. Entre de novo para usar cupons.";

export class CouponError extends Error {
  readonly reason?: string;

  constructor(message: string, reason?: string) {
    super(message);
    this.name = "CouponError";
    this.reason = reason;
  }
}

function filled(v: unknown): string | undefined {
  return typeof v === "string" && v !== "" ? v : undefined;
}

/** A recusa de /api/cupom: a tela mostra o message; a medição, o reason. */
export function promoCheckError(data: { error?: unknown; message?: unknown; reason?: unknown }): CouponError {
  if (data.error === "login_required") {
    return new CouponError(PROMO_SESSION_EXPIRED);
  }
  return new CouponError(filled(data.message) ?? PROMO_REFUSAL, filled(data.reason));
}

/** O reason do coupon_error para um erro de cupom: o rótulo, senão o texto. */
export function couponErrorReason(err: unknown): string {
  if (err instanceof CouponError) {
    return err.reason ?? err.message;
  }
  return err instanceof Error ? err.message : PROMO_REFUSAL;
}

/** O reason do coupon_error para a recusa do pedido (POST /api/pedido com coupon_invalid). */
export function couponReplyReason(data: { message?: unknown; reason?: unknown }): string {
  return filled(data.reason) ?? filled(data.message) ?? "coupon_invalid";
}
