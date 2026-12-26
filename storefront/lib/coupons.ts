import { brl } from "@/lib/format";
import { unitPriceFor, type PaymentMethod } from "@/lib/payment";
import { unitCount } from "@/lib/units";

export const REFERRAL_MIN_ORDER_CENTS = 10000;

/**
 * G1190: o servidor recusa o pedido com mais de 20 cupons (maxCoupons em
 * internal/api/coupons.go, erro "cupons demais"). A tela mostra o mesmo limite. Não muda
 * valor nem regra de cupom.
 */
export const MAX_COUPONS = 20;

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
  return Math.min(available, Math.floor(totalCents / minOrderCents), MAX_COUPONS);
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

/**
 * G1187: a caixa "Tem um código?" quando a resposta não é JSON (página de erro do Railway
 * ou da Vercel). Texto do Designer (design.md, 13ª volta). O GA recebe um rótulo fixo, nunca
 * o erro cru.
 */
export const PROMO_UNCHECKED = "Não conseguimos conferir o código agora. Nada foi cobrado. Toque em APLICAR de novo ou siga sem ele.";
export const PROMO_UNCHECKED_GA = "código não conferido no momento";

/** O motivo que vai ao GA (coupon_error): o rótulo fixo no lugar da frase da falha. */
export function couponErrorReason(message: string): string {
  return message === PROMO_UNCHECKED ? PROMO_UNCHECKED_GA : message;
}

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

/**
 * Confere o código em /api/cupom. Lote 177: com as linhas, o servidor diz quais são
 * novidade (eligibleSkus). G1187: corpo que não é JSON vira PROMO_UNCHECKED, e não
 * "Unexpected token…".
 */
export async function checkPromo(code: string, lines: readonly { sku: string; qty: number }[]): Promise<PromoCoupon> {
  const res = await fetch("/api/cupom", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, lines: promoCheckLines(lines) }),
  });
  const body: unknown = await res.json().catch(() => null);
  if (body === null || typeof body !== "object") {
    throw new Error(PROMO_UNCHECKED);
  }
  const data = body as Partial<PromoCoupon> & { error?: string; message?: string };
  const promo = res.ok ? promoFrom(data) : null;
  if (promo) {
    return promo;
  }
  if (data.error === "login_required") {
    throw new Error("Sua sessão expirou. Entre de novo para usar cupons.");
  }
  throw new Error(data.message ?? "Esse cupom não pôde ser aplicado.");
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
