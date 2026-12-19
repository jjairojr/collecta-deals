"use client";

import Link from "next/link";
import ArtPlaceholder from "@/components/ui/ArtPlaceholder";
import { singleItem, trackAddToCart, trackFreeShippingAddSuggested } from "@/lib/analytics";
import { useCart } from "@/lib/cart";
import { singleToCartLine } from "@/lib/cart-lines";
import { brl } from "@/lib/format";
import { cartCompleteWith, type SuggestCard } from "@/lib/free-shipping-nudge";
import { gameArtHue } from "@/lib/games";
import type { Single } from "@/lib/types";

const LIST = "carrinho_complete_com";

// Lote 256: a faixa "Complete com", logo abaixo da barra do frete grátis do carrinho. Cartas
// avulsas com estoque, do jogo do carrinho, que cabem no que falta (completeWith).
// `missingCents` é o que falta no Pix, null quando o frete já é grátis ou o servidor não tem
// mínimo: aí a faixa some, como some sem carta para sugerir. Aparece também com o aviso do
// envelope no lugar da barra (carrinho só de cartas, longe do mínimo). G800: some também
// quando falta mais que o carrinho no Pix (`cartPixCents`). A conta é cartCompleteWith, a
// mesma do "Ver cartas" da barra fixa (G799).
export default function CompleteWith({
  missingCents,
  cartPixCents,
  cards,
  gameBySku,
}: {
  missingCents: number | null;
  cartPixCents: number;
  cards: SuggestCard[];
  gameBySku: Record<string, string>;
}) {
  const { lines, add } = useCart();
  const picks = cartCompleteWith(cards, lines, gameBySku, missingCents, cartPixCents);
  if (missingCents === null || picks.length === 0) {
    return null;
  }

  const put = (card: SuggestCard) => {
    const item: Single = { ...card, kind: "single", language: card.language ?? "" };
    // Uma unidade, no limite do estoque (o carrinho não passa dele).
    if (add(singleToCartLine(item), 1) > 0) {
      trackAddToCart(singleItem(item), LIST);
      trackFreeShippingAddSuggested(singleItem(item), missingCents / 100);
    }
  };

  return (
    <section data-complete-com className="mt-4" aria-labelledby="complete-com">
      <h3 id="complete-com" className="font-pixel text-[9px] text-brand-soft">
        COMPLETE COM
      </h3>
      <ul className="-mx-1 mt-2 flex snap-x gap-2.5 overflow-x-auto px-1 pb-2">
        {picks.map((c) => (
          <li key={c.sku} className="w-[118px] shrink-0 snap-start overflow-hidden rounded-[10px] border-2 border-surface bg-surface">
            <Link href={`/carta/${c.slug}`} className="block">
              <div className="relative aspect-[5/7] border-b-2 border-outline">
                <ArtPlaceholder
                  hue={gameArtHue(c.game)}
                  angle="90"
                  label="FOTO"
                  imageURL={c.imageURL}
                  alt={`${c.name} ${c.number} · ${c.set} · carta ${c.gameLabel}`}
                  list
                />
              </div>
              <div className="px-2 pt-1.5">
                <div className="line-clamp-2 min-h-[2.5em] text-[12px] font-bold leading-[1.25] text-white">{c.name}</div>
                <div className="mt-1 font-pixel text-[9px] text-brand">{brl(c.price)}</div>
                <div className="text-[10px] text-muted">no Pix</div>
              </div>
            </Link>
            <div className="p-2">
              <button
                type="button"
                onClick={() => put(c)}
                aria-label={`Adicionar ${c.name} ao carrinho`}
                className="arcade-press sticker min-h-11 w-full rounded-[8px] bg-royal px-1 font-pixel text-[8px] text-white [--sh:3px]"
              >
                + ADICIONAR
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
