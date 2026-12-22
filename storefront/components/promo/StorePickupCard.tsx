"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { showGiftPickup } from "@/lib/gift-pickup";

/**
 * Lote 277 (E325): no alto de /loja, o cartão "Compre no site e retire aqui até 24/12 às 20h",
 * com links para os selados Pokémon e o hub de One Piece. Só links, nenhum produto, preço ou
 * estoque. Some a partir de 25/12 pela mesma conta do #375. /loja é página estática, então o
 * navegador refaz a conta com a data de hoje, como no GiftPickupLine.
 */
export const STORE_PICKUP_TITLE = "Compre no site e retire aqui até 24/12 às 20h";
export const STORE_PICKUP_LINE = "No checkout, escolha a retirada na loja. É grátis.";
export const STORE_PICKUP_LINKS = [
  { label: "SELADOS POKEMON", href: "/selado/pokemon", tone: "bg-brand" },
  { label: "ONE PIECE", href: "/one-piece-card-game", tone: "bg-royal" },
] as const;

export default function StorePickupCard({ initial = false }: { initial?: boolean }) {
  const [show, setShow] = useState(initial);
  useEffect(() => {
    setShow(showGiftPickup());
  }, []);
  if (!show) {
    return null;
  }
  return (
    <section className="sticker rounded-[14px] bg-surface p-6 sm:p-7 [--sh:6px]">
      <h2 className="font-display text-[20px] font-bold leading-tight text-white">{STORE_PICKUP_TITLE}</h2>
      <p className="mt-2 text-[14px] leading-snug text-white/90">{STORE_PICKUP_LINE}</p>
      <div className="mt-4 flex flex-wrap gap-3">
        {STORE_PICKUP_LINKS.map(({ label, href, tone }) => (
          <Link
            key={href}
            href={href}
            className={`arcade-press sticker rounded-[10px] ${tone} px-4 py-2.5 font-pixel text-[9px] text-white [--sh:4px]`}
          >
            {label}
          </Link>
        ))}
      </div>
    </section>
  );
}
