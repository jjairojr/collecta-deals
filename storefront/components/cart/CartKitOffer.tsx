"use client";

import { useEffect, useRef } from "react";
import { cartLineItem, trackAddToCart, trackRemoveFromCart, trackViewItemList } from "@/lib/analytics";
import { useCart } from "@/lib/cart";
import { kitLabel, kitToCartLine } from "@/lib/cart-lines";
import { brl } from "@/lib/format";
import { boosterKitSwap, type BoosterKitOffer } from "@/lib/offers";

const OFFER_LIST = "carrinho_kit_30anos";

// Cart suggestion of the 30th anniversary booster kit (picked from real stock by
// the page). Hidden once a kit of it is in the cart. G1106: when the loose boosters
// in the cart already add up to a kit, it offers to swap them for the largest kit
// that fits, with the saving from the prices already in the cart.
export default function CartKitOffer({ offer }: { offer?: BoosterKitOffer }) {
  const { lines, add, setQty } = useCart();
  const seen = useRef(false);
  const busy = useRef(false);
  const swap = boosterKitSwap(offer, lines);
  const kitInCart = offer ? lines.some((l) => l.slug === offer.item.slug && (offer.item.kits ?? []).some((k) => k.sku === l.sku)) : true;
  const show = offer !== undefined && lines.length > 0 && (swap !== undefined || !kitInCart);
  const kit = swap ? swap.kit : offer?.kit;

  useEffect(() => {
    if (show && offer && kit && !seen.current) {
      seen.current = true;
      trackViewItemList([cartLineItem({ ...kitToCartLine(offer.item, kit, offer.item.qty), qty: 1 })], OFFER_LIST, OFFER_LIST);
    }
  }, [show, offer, kit]);

  // Um toque troca uma vez: o próximo só depois de o carrinho mudar.
  useEffect(() => {
    busy.current = false;
  }, [lines]);

  if (!show || !offer || !kit) {
    return null;
  }
  const { item } = offer;
  const each = Math.round(kit.price / kit.units);

  const onAdd = () => {
    const line = kitToCartLine(item, kit, item.qty);
    if (add(line) > 0) {
      trackAddToCart(cartLineItem({ ...line, qty: 1 }), OFFER_LIST);
    }
  };

  // O kit entra antes; os avulsos só saem se ele entrou.
  const onSwap = () => {
    if (!swap || busy.current) {
      return;
    }
    busy.current = true;
    const line = kitToCartLine(item, kit, item.qty);
    if (add(line) > 0) {
      trackAddToCart(cartLineItem({ ...line, qty: 1 }), OFFER_LIST);
      setQty(swap.loose, swap.loose.qty - kit.units);
      trackRemoveFromCart({ ...swap.loose, qty: kit.units });
    } else {
      busy.current = false;
    }
  };

  return (
    <div
      className="sticker flex items-center gap-4 rounded-[14px] bg-brand-soft p-4"
      style={{ ["--sh" as string]: "5px" }}
    >
      <div className="min-w-0 flex-1">
        <div className="font-pixel text-[8px] text-royal">LEVE MAIS, PAGUE MENOS</div>
        <div className="font-display mt-1 truncate text-lg font-bold leading-tight text-outline">
          {item.name} · {kitLabel(kit.units)}
        </div>
        {swap ? (
          <div className="text-sm text-on-soft">
            Kit com {kit.units} unidades: sai a {brl(each)} cada e você economiza {brl(swap.saving)}.
          </div>
        ) : (
          <div className="text-sm text-on-soft">
            {brl(kit.price)} no Pix · {brl(each)} cada
            {item.price > each ? ` (avulso ${brl(item.price)})` : ""}
          </div>
        )}
      </div>
      {swap ? (
        <button
          type="button"
          onClick={onSwap}
          aria-label={`Trocar ${kit.units} unidades avulsas por ${item.name} ${kitLabel(kit.units)}`}
          className="arcade-press sticker shrink-0 rounded-[8px] bg-royal px-3 py-2 font-pixel text-[9px] text-white [--sh:3px]"
        >
          TROCAR
        </button>
      ) : (
        <button
          type="button"
          onClick={onAdd}
          aria-label={`Adicionar ${item.name} ${kitLabel(kit.units)} ao carrinho`}
          className="arcade-press sticker shrink-0 rounded-[8px] bg-royal px-3 py-2 font-pixel text-[9px] text-white [--sh:3px]"
        >
          + ADD
        </button>
      )}
    </div>
  );
}
