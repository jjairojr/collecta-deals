import Link from "next/link";
import { freeShippingBanner } from "@/lib/free-shipping";

/**
 * Lote 164 (G526): the free shipping rule at the top of every page, still, so the buyer sees it
 * on the first screen at 360px (the bar below scrolls on the phone). The minimum, the
 * boosters' quantity and which booster come from the server; without either rule there is no strip. Outside the
 * pre-order check (DeadlineBar): it says nothing about delivery dates.
 */
export default function FreeShippingStrip({ minBRL, booster }: { minBRL: number; booster: { qty: number; name: string } | null }) {
  const text = freeShippingBanner(minBRL, booster);
  if (!text) {
    return null;
  }
  return (
    <Link
      href="/frete"
      data-faixa-frete
      className="block border-b-4 border-outline bg-brand px-2 py-1.5 text-center sm:px-3 font-display text-[13px] font-bold leading-tight text-ink text-balance sm:text-sm"
    >
      {text}
    </Link>
  );
}
