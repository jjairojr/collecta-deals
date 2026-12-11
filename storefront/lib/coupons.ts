import { brl } from "@/lib/format";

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
}

/** A resposta de /api/cupom vira cupom, ou null se não trouxer um desconto válido. */
export function promoFrom(data: Partial<PromoCoupon>): PromoCoupon | null {
  const { code, percentBps = 0, valueCents = 0 } = data;
  const kind = data.kind === "fixed" ? "fixed" : "percent";
  if (!code || !((kind === "fixed" ? valueCents : percentBps) > 0)) {
    return null;
  }
  return { code, kind, percentBps, valueCents };
}

/** A mesma conta do servidor (internal/promos/promos.go, DiscountCents). */
export function promoDiscountCents(itemsCents: number, promo: PromoCoupon): number {
  if (promo.kind === "fixed") {
    return Math.min(promo.valueCents, itemsCents);
  }
  return Math.floor((itemsCents * promo.percentBps) / 10000);
}

export function promoLabel(promo: PromoCoupon): string {
  return promo.kind === "fixed" ? `${brl(promo.valueCents)} nos itens` : `${promo.percentBps / 100}% nos itens`;
}
