"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import TrackViewItemList from "@/components/analytics/TrackViewItemList";
import ArtPlaceholder from "@/components/ui/ArtPlaceholder";
import { sealedItem, trackSelectItem } from "@/lib/analytics";
import { brl } from "@/lib/format";
import type { Sealed } from "@/lib/types";

// Lote 292 (G891): produtos na 1ª tela do celular. Cartões de 132 px que rolam de lado, na
// identidade do SealedCard. Some a partir de sm (640 px) e com menos de 2 itens. O último cartão
// leva à lista inteira, com a contagem real de selados em estoque sem pré-venda.
// O view_item_list só vale quando a fileira está à vista: abaixo de sm (max-width 639px). No
// computador ela fica em display:none, e o evento não pode sair (condição do CEO no #406).
export const STOCK_ROW_MEDIA = "(max-width: 639px)";

export default function StockRow({
  items,
  total,
  href,
  listId,
  listName,
}: {
  items: Sealed[];
  total: number;
  href: string;
  listId: string;
  listName: string;
}) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    setVisible(window.matchMedia(STOCK_ROW_MEDIA).matches);
  }, []);
  if (items.length < 2) return null;
  return (
    <section className="mt-3 sm:hidden" aria-labelledby={`${listId}-titulo`} data-testid="stock-row">
      {visible && <TrackViewItemList items={items} listId={listId} listName={listName} />}
      <h2 id={`${listId}-titulo`} className="font-pixel text-[9px] leading-5 text-brand">
        EM ESTOQUE AGORA
      </h2>
      <ul className="-mx-5 mt-1.5 flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-px-5 px-5 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {items.map((item) => (
          <li key={item.slug} className="w-[132px] shrink-0 snap-start">
            <Link
              href={`/selado/${item.slug}`}
              onClick={() => trackSelectItem(sealedItem(item), listName)}
              className="arcade-press sticker flex h-full flex-col overflow-hidden rounded-[14px] bg-brand-soft [--sh:4px]"
            >
              <div className="h-[88px] border-b-4 border-outline bg-white p-1.5">
                <ArtPlaceholder hue="royal" angle="45" label="FOTO DA CAIXA" imageURL={item.imageURL} alt={item.name} fit="contain" />
              </div>
              <div className="flex flex-1 flex-col gap-1 px-2.5 pb-2.5 pt-2">
                <p className="font-display line-clamp-3 text-[14px] font-bold leading-[17px] text-outline">{item.name}</p>
                <p className="mt-auto font-pixel text-[10px] leading-4 text-royal">
                  <span className="whitespace-nowrap">{brl(item.price)}</span>
                  {item.cardPrice !== undefined && <span className="block text-[8px] leading-3">NO PIX</span>}
                </p>
              </div>
            </Link>
          </li>
        ))}
        <li className="w-[132px] shrink-0 snap-start">
          <Link
            href={href}
            className="arcade-press sticker flex h-full items-center justify-center rounded-[14px] bg-royal px-3 text-center font-pixel text-[10px] leading-5 text-white [--sh:4px]"
          >
            VER OS {total} SELADOS ›
          </Link>
        </li>
      </ul>
    </section>
  );
}
