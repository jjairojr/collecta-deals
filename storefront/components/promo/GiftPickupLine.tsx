"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Container from "@/components/ui/Container";
import { GIFT_PICKUP_LINE, showGiftPickup } from "@/lib/gift-pickup";

/**
 * Lote 274: a linha "Presente de Natal: retire na loja até 24/12 às 20h", que leva ao guia de
 * presente. O servidor passa `initial` e o navegador refaz a conta com a data de hoje, como no
 * ChristmasClosedNote: uma página ISR montada antes perde a linha sozinha em 24/12 às 20h (G918).
 * `bar` é a faixa fina no alto da home; sem ela, o cartão curto do /pokemon-tcg.
 */
// G846: a 360 e a 390 a linha quebrava em "…até 24/12 às" / "20h". O espaço fixo deixa "às 20h"
// junto. Feito aqui, e não na frase, para não mexer no texto que o #378 muda.
const PICKUP_TEXT = GIFT_PICKUP_LINE.replace(/ às (\d{1,2}h)/, " às\u00a0$1");

export default function GiftPickupLine({
  initial = false,
  href,
  bar = false,
  className = "",
}: {
  initial?: boolean;
  href: string;
  bar?: boolean;
  className?: string;
}) {
  const [show, setShow] = useState(initial);
  useEffect(() => {
    setShow(showGiftPickup());
  }, []);
  if (!show) {
    return null;
  }
  const line = (
    <>
      <span className="min-w-0 text-[14px] font-bold leading-snug text-white">{PICKUP_TEXT}</span>
      <span aria-hidden="true" className="shrink-0 font-pixel text-[10px] text-brand">
        ›
      </span>
    </>
  );
  if (bar) {
    return (
      <Link href={href} className={`block border-b-4 border-outline bg-surface ${className}`}>
        <Container className="flex min-h-11 items-center justify-between gap-3 py-2">{line}</Container>
      </Link>
    );
  }
  return (
    <Link
      href={href}
      className={`arcade-press sticker flex min-h-11 items-center justify-between gap-3 rounded-[10px] bg-surface px-4 py-2.5 [--sh:4px] ${className}`}
    >
      {line}
    </Link>
  );
}
