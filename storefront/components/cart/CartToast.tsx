"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { BarViewEvent, FreeShippingNudgeBar, useFreeShippingUnlocked } from "@/components/cart/FreeShippingNudge";
import { sealedItem, trackAddToCart, trackViewItemList } from "@/lib/analytics";
import { useCart } from "@/lib/cart";
import { lineKey } from "@/lib/cart-add";
import { lineTitle } from "@/lib/cart-links";
import { sealedToCartLine } from "@/lib/cart-lines";
import { capText, inCartText, toastOffer } from "@/lib/cart-notice";
import { showsEnvelopeNote } from "@/lib/cards-envelope";
import { brl } from "@/lib/format";
import { nudgeBar, toastShowsNudge } from "@/lib/free-shipping-nudge";
import type { Accessory } from "@/lib/types";

const OFFER_LIST = "oferta_toast_acessorio";

// G1038 (design.md:16647): o aviso abre do lado oposto ao toque. Toque nos 45% de cima da
// tela: embaixo, como antes. Toque mais abaixo, ou sem toque (teclado): em cima. Assim não
// tapa o ADICIONAR nem o COMPRAR AGORA. A 320, com 50% a slab ainda tapava 16 px.
const TOP_LIMIT = 0.45;
const SIDE = {
  bottom: {
    box: "bottom-[calc(0.5rem+var(--barra-fixa,0px))] sm:bottom-[calc(1rem+var(--barra-fixa,0px))]",
    rise: "animate-rise",
    close: "-top-8",
  },
  top: {
    box: "top-[max(0.5rem,env(safe-area-inset-top))] sm:top-6",
    rise: "animate-drop",
    close: "-bottom-8",
  },
} as const;

// "Added to cart" toast: how many of that product are in the cart now, or why the
// tap put nothing in. After a raw single it also offers one card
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
  // Onde foi o último toque, sem contar os de dentro do aviso: o "+ ADD" não faz o aviso
  // trocar de lado.
  const tapY = useRef<number | null>(null);
  const visibleRef = useRef(false);
  visibleRef.current = visible;
  const [side, setSide] = useState<"top" | "bottom">("top");

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if ((e.target as Element | null)?.closest?.("[data-aviso-carrinho]")) return;
      tapY.current = e.clientY;
    };
    window.addEventListener("pointerdown", onDown, { capture: true, passive: true });
    return () => window.removeEventListener("pointerdown", onDown, { capture: true });
  }, []);

  const offer = toastOffer(accessory, lastAdded, lines);

  useEffect(() => {
    if (!lastAdded) {
      return;
    }
    // O lado só é escolhido com o aviso fechado: dois toques seguidos não fazem ele pular.
    if (!visibleRef.current) {
      const y = tapY.current;
      setSide(y !== null && y < window.innerHeight * TOP_LIMIT ? "bottom" : "top");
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
      data-aviso-carrinho
      className={`fixed inset-x-3 z-50 sm:inset-x-auto sm:right-6 sm:w-[360px] ${SIDE[side].box}`}
      // G1038: hover só com mouse (G721). No toque, o celular dispara o enter e nunca o leave,
      // e o aviso não fechava mais. No toque o tempo corre sempre.
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") setHover(true);
      }}
      onPointerLeave={() => setHover(false)}
    >
      <div className={`sticker ${SIDE[side].rise} relative rounded-[12px] bg-outline p-3 sm:p-3.5 [--sh:5px]`}>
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
                <div className="line-clamp-2 break-words text-[13px] font-bold leading-[18px] text-white">{lineTitle(shown)}</div>
              </>
            ) : (
              <>
                <div className="text-sm font-bold leading-snug text-white">{capText(shown.stock)}</div>
                <div className="line-clamp-2 break-words text-xs text-muted">{lineTitle(shown)}</div>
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
            e o toque termina acima do VER, sem encostar nele. Com o aviso em cima (G1038),
            o × fica logo abaixo do canto, sem sair pelo topo da tela. */}
        <button
          type="button"
          onClick={() => {
            setVisible(false);
            setHover(false);
          }}
          aria-label="Fechar aviso"
          className={`absolute -right-5 ${SIDE[side].close} grid h-11 w-11 place-items-center`}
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
            {shown.entered ? inCartText(qty) : capText(shown.stock)} {lineTitle(shown)}
          </span>
        )}
      </p>
      {card}
    </>
  );
}
