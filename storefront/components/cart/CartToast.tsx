"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { BarViewEvent, FreeShippingNudgeBar, useFreeShippingUnlocked } from "@/components/cart/FreeShippingNudge";
import { sealedItem, trackAddToCart, trackViewItemList } from "@/lib/analytics";
import { useCart } from "@/lib/cart";
import { lineKey } from "@/lib/cart-add";
import { sealedToCartLine } from "@/lib/cart-lines";
import { capText, inCartText } from "@/lib/cart-notice";
import { showsEnvelopeNote } from "@/lib/cards-envelope";
import { brl } from "@/lib/format";
import { nudgeBar, toastShowsNudge } from "@/lib/free-shipping-nudge";
import type { Accessory } from "@/lib/types";

const OFFER_LIST = "oferta_toast_acessorio";

// "Added to cart" toast: how many of that product are in the cart now, or why the
// tap put nothing in. After a single or a graded slab it also offers one card
// accessory (sleeve or toploader, picked from real stock by the layout) with a
// one-tap add. Without an offer it closes after 2.6 s; with one it stays longer
// and pauses while the pointer is over it. Lote 256: the cart's free shipping bar, too.
export default function CartToast({
  accessory,
  freeShippingMinBRL = 0,
}: {
  accessory?: Accessory;
  freeShippingMinBRL?: number;
}) {
  const { lastAdded, lines, total, add } = useCart();
  useFreeShippingUnlocked(freeShippingMinBRL);
  const pathname = usePathname();
  // O COMPRAR AGORA põe no carrinho e abre o checkout: lá o aviso só atrapalharia.
  const onCheckout = pathname === "/checkout";
  const [visible, setVisible] = useState(false);
  const [hover, setHover] = useState(false);
  const seen = useRef<number | null>(null);

  const offer =
    accessory &&
    lastAdded?.kind === "single" &&
    lastAdded.sku !== accessory.sku &&
    !lines.some((l) => l.sku === accessory.sku)
      ? accessory
      : undefined;

  useEffect(() => {
    if (!lastAdded) {
      return;
    }
    setVisible(true);
  }, [lastAdded]);

  useEffect(() => {
    if (!visible || hover) {
      return;
    }
    const t = setTimeout(() => setVisible(false), offer ? 7000 : 2600);
    return () => clearTimeout(t);
  }, [visible, hover, offer, lastAdded]);

  useEffect(() => {
    if (visible && offer && lastAdded && seen.current !== lastAdded.nonce) {
      seen.current = lastAdded.nonce;
      trackViewItemList([sealedItem(offer)], OFFER_LIST, OFFER_LIST);
    }
  }, [visible, offer, lastAdded]);

  const qty = lines.find((l) => lineKey(l) === lastAdded?.key)?.qty ?? 0;
  const shown = visible && qty > 0 && !onCheckout ? lastAdded : null;
  // Lote 256: a mesma conta da barra do carrinho, no Pix (useCart().total). No /carrinho o
  // aviso vai sem a barra: a barra fixa do carrinho já mostra o que falta.
  const bar = toastShowsNudge(pathname)
    ? nudgeBar(freeShippingMinBRL, total, showsEnvelopeNote(lines, Math.round(freeShippingMinBRL * 100) - total))
    : null;

  const addOffer = () => {
    if (!offer) {
      return;
    }
    if (add(sealedToCartLine(offer, offer.qty)) > 0) {
      trackAddToCart(sealedItem(offer), OFFER_LIST);
    }
  };

  const card = shown && (
    <div
      className="fixed inset-x-3 bottom-[calc(0.5rem+var(--barra-fixa,0px))] z-50 sm:inset-x-auto sm:bottom-[calc(1rem+var(--barra-fixa,0px))] sm:right-6 sm:w-[360px]"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <div className="sticker animate-rise relative rounded-[12px] bg-outline p-3 sm:p-3.5 [--sh:5px]">
        <div className="flex items-center gap-3">
          {shown.entered && (
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[8px] border-2 border-outline bg-brand-soft font-pixel text-[8px] text-outline">
              OK
            </span>
          )}
          <div className="min-w-0 flex-1">
            {shown.entered ? (
              <>
                <div className="font-pixel text-[8px] text-brand-soft">{inCartText(qty)}</div>
                <div className="line-clamp-2 break-words text-[13px] font-bold leading-[18px] text-white">{shown.name}</div>
              </>
            ) : (
              <>
                <div className="text-sm font-bold leading-snug text-white">{capText(shown.stock)}</div>
                <div className="line-clamp-2 break-words text-xs text-muted">{shown.name}</div>
              </>
            )}
          </div>
          <Link
            href="/carrinho"
            onClick={() => setVisible(false)}
            className="arcade-press sticker shrink-0 rounded-[8px] bg-brand px-3 py-2 font-pixel text-[9px] text-white [--sh:3px]"
          >
            VER
          </Link>
        </div>
        {/* G881: a 320 o aviso cobre o COMPRAR AGORA por até 7 s. O "×" fecha na hora.
            Fica no canto de cima, fora da linha: a 320 não sobra largura na linha sem
            quebrar o "NO CARRINHO: N". Toque de 44 px; o círculo de 28 px fica no canto,
            e o toque termina acima do VER, sem encostar nele. */}
        <button
          type="button"
          onClick={() => {
            setVisible(false);
            setHover(false);
          }}
          aria-label="Fechar aviso"
          className="absolute -right-5 -top-8 grid h-11 w-11 place-items-center"
        >
          <span
            aria-hidden="true"
            className="grid h-7 w-7 place-items-center rounded-full border-2 border-brand-soft bg-outline text-[18px] leading-none text-white"
          >
            ×
          </span>
        </button>
        {bar && (
          <>
            <BarViewEvent place="toast" bar={bar} />
            <FreeShippingNudgeBar bar={bar} className="mt-2 border-t-2 border-surface pt-2" />
          </>
        )}
        {offer && (
          <div className="mt-2 flex items-center gap-3 border-t-2 border-surface pt-2">
            <div className="min-w-0 flex-1">
              <div className="font-pixel text-[8px] text-brand-soft">PROTEJA A CARTA</div>
              <div className="truncate text-sm text-white">{offer.name}</div>
              <div className="font-pixel text-[9px] text-brand">{brl(offer.price)}</div>
            </div>
            <button
              type="button"
              onClick={addOffer}
              aria-label={`Adicionar ${offer.name} ao carrinho`}
              className="arcade-press sticker shrink-0 rounded-[8px] bg-royal px-3 py-2 font-pixel text-[9px] text-white [--sh:3px]"
            >
              + ADD
            </button>
          </div>
        )}
      </div>
    </div>
  );

  // The region stays on the page: a screen reader only announces text that gets into
  // one it already knows. The nonce makes it read a repeated sentence again.
  return (
    <>
      <p role="status" className="sr-only">
        {shown && (
          <span key={shown.nonce}>
            {shown.entered ? inCartText(qty) : capText(shown.stock)} {shown.name}
          </span>
        )}
      </p>
      {card}
    </>
  );
}
