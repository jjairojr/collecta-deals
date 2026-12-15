"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import ToastBox from "@/components/cart/ToastBox";
import { sealedItem, trackAddToCart, trackViewItemList } from "@/lib/analytics";
import { useCart } from "@/lib/cart";
import { lineKey } from "@/lib/cart-add";
import { sealedToCartLine } from "@/lib/cart-lines";
import { capText, inCartText, packCapText } from "@/lib/cart-notice";
import { brl } from "@/lib/format";
import type { Accessory } from "@/lib/types";

const OFFER_LIST = "oferta_toast_acessorio";

// "Added to cart" toast: how many of that product are in the cart now, or why the
// tap put nothing in. After a single or a graded slab it also offers one card
// accessory (sleeve or toploader, picked from real stock by the layout) with a
// one-tap add. Without an offer it closes after 2.6 s; with one, or when no whole
// kit fits, it stays longer, and pauses while the mouse moves over it, until it leaves.
export default function CartToast({ accessory }: { accessory?: Accessory }) {
  const { lastAdded, lines, add, toastNear } = useCart();
  // O COMPRAR AGORA põe no carrinho e abre o checkout: lá o aviso só atrapalharia.
  const onCheckout = usePathname() === "/checkout";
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

  // A frase do kit que não cabe tem 3 ou 4 linhas no celular: precisa do tempo longo.
  const longer = offer !== undefined || (lastAdded?.wholePacks === true && !lastAdded.entered);

  useEffect(() => {
    if (!visible || hover) {
      return;
    }
    const t = setTimeout(() => setVisible(false), longer ? 7000 : 2600);
    return () => clearTimeout(t);
  }, [visible, hover, longer, lastAdded]);

  // Fechou com o mouse em cima (VER): a saída do mouse não chega, e o próximo aviso ficaria preso.
  useEffect(() => {
    if (!visible) {
      setHover(false);
    }
  }, [visible]);

  useEffect(() => {
    if (visible && offer && lastAdded && seen.current !== lastAdded.nonce) {
      seen.current = lastAdded.nonce;
      trackViewItemList([sealedItem(offer)], OFFER_LIST, OFFER_LIST);
    }
  }, [visible, offer, lastAdded]);

  const qty = lines.find((l) => lineKey(l) === lastAdded?.key)?.qty ?? 0;
  const shown = visible && qty > 0 && !onCheckout ? lastAdded : null;

  const capped = shown && (shown.wholePacks ? packCapText(qty, shown.stock) : capText(shown.stock));

  const addOffer = () => {
    if (!offer) {
      return;
    }
    // O aviso do acessório aparece no mesmo lugar.
    if (lastAdded?.spot) {
      toastNear(lastAdded.spot);
    }
    if (add(sealedToCartLine(offer, offer.qty)) > 0) {
      trackAddToCart(sealedItem(offer), OFFER_LIST);
    }
  };

  const card = shown && (
    <ToastBox
      spot={shown.spot}
      onClose={() => setVisible(false)}
      footClassName="bottom-[calc(1rem+var(--barra-fixa,0px))]"
      // Só o mouse para em cima, e mexendo: no iPhone o toque também contava, e o aviso que aparece
      // embaixo do mouse parado não fechava mais. Sem movimento, o navegador manda o evento com zero.
      onPointerMove={(e) => {
        if (e.pointerType === "mouse" && (e.movementX !== 0 || e.movementY !== 0)) {
          setHover(true);
        }
      }}
      onPointerLeave={() => setHover(false)}
    >
      <div className="flex items-center gap-3">
        {shown.entered && (
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[8px] border-2 border-outline bg-brand-soft font-pixel text-[8px] text-outline">
            OK
          </span>
        )}
        <div className="min-w-0 flex-1">
          {shown.entered ? (
            <>
              <div className="font-pixel text-[8px] text-brand-soft">{inCartText(qty)}</div>
              <div className="truncate text-sm font-bold text-white">{shown.name}</div>
            </>
          ) : (
            <>
              <div className="text-sm font-bold leading-snug text-white">{capped}</div>
              <div className="truncate text-xs text-muted">{shown.name}</div>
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
      {offer && (
        <div className="mt-3 flex items-center gap-3 border-t-2 border-surface pt-3">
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
    </ToastBox>
  );

  // The region stays on the page: a screen reader only announces text that gets into
  // one it already knows. The nonce makes it read a repeated sentence again.
  return (
    <>
      <p role="status" className="sr-only">
        {shown && (
          <span key={shown.nonce}>
            {shown.entered ? inCartText(qty) : capped} {shown.name}
          </span>
        )}
      </p>
      {card}
    </>
  );
}
