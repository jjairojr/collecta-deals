import Link from "next/link";
import { freeShippingBanner } from "@/lib/free-shipping";

/**
 * Lote 164 (G526): the free shipping rule at the top of every page, still, so the buyer sees it
 * on the first screen at 360px (the bar below scrolls on the phone). The minimum and the
 * boosters' quantity come from the server; without either rule there is no strip. Outside the
 * pre-order check (DeadlineBar): it says nothing about delivery dates.
 */
export default function FreeShippingStrip({ minBRL, boosterQty }: { minBRL: number; boosterQty: number }) {
  const text = freeShippingBanner(minBRL, boosterQty);
  if (!text) {
    return null;
  }
  return (
    <Link
      href="/frete"
      data-faixa-frete
      className="block border-b-4 border-outline bg-brand px-3 py-1.5 text-center font-display text-[13px] font-bold leading-tight text-ink text-balance sm:text-sm"
    >
      {text}
    </Link>
  );
}
