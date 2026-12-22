"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { showGiftPickup } from "@/lib/gift-pickup";
import type { GiftShelfItem } from "@/lib/gift-shelf";

/**
 * Lote 275: o cartão "Presente de One Piece" do hub, no lugar e no estilo do cartão do Pokémon
 * (GiftPickupLine). O servidor passa `initial` e o navegador refaz a conta com a data de hoje:
 * uma página ISR montada antes perde o bloco sozinha em 24/12 às 20h (G918).
 */
export default function GiftShelf({
  initial = false,
  title,
  line,
  items,
  className = "",
}: {
  initial?: boolean;
  title: string;
  line: string;
  items: GiftShelfItem[];
  className?: string;
}) {
  const [show, setShow] = useState(initial);
  useEffect(() => {
    setShow(showGiftPickup());
  }, []);
  if (!show || items.length === 0) {
    return null;
  }
  return (
    <section className={`sticker rounded-[10px] bg-surface px-4 py-3 [--sh:4px] ${className}`}>
      <h2 className="text-[17px] font-bold leading-tight text-white">{title}</h2>
      <p className="mt-1 text-[14px] leading-snug text-white/85">{line}</p>
      <ul className="mt-2 divide-y divide-white/15">
        {items.map((item) => (
          <li key={item.href}>
            <Link href={item.href} className="flex min-h-11 items-center justify-between gap-3 py-2">
              <span className="min-w-0">
                <span className="block text-[14px] font-bold leading-snug text-white">{item.label}</span>
                <span className="block text-[13px] leading-snug text-muted">{item.detail}</span>
              </span>
              <span aria-hidden="true" className="shrink-0 font-pixel text-[10px] text-brand">
                ›
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
