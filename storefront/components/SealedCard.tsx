"use client";

import Link from "next/link";
import { sealedItem, trackSelectItem } from "@/lib/analytics";
import { brl } from "@/lib/format";
import { GAME_NAMES } from "@/lib/games";
import { CARD_PRICED_INSTALLMENTS, SEM_JUROS, cardPlan } from "@/lib/payment";
import { preorderCard } from "@/lib/preorder";
import ArtPlaceholder from "@/components/ui/ArtPlaceholder";
import { stockLabel } from "@/lib/stock";
import type { Accessory, Sealed } from "@/lib/types";

// Grid item for a boxy product (sealed or accessory). Light-pink sticker with a
// blue box-art block. Links to the product page for its kind.
export default function SealedCard({
  item,
  priority = false,
  showGame = false,
  row = false,
}: {
  item: Sealed | Accessory;
  /** Lote 186 (G601): um dos 2 primeiros da lista, na 1ª tela do celular: a foto carrega já, sem esperar. */
  priority?: boolean;
  /** Busca que mistura jogos (G626): o nome do jogo abre a linha, se ainda não está nela. */
  showGame?: boolean;
  /**
   * Lote 236 (G740): abaixo de 640 px, a foto vai para a esquerda e o preço cabe na 1ª tela.
   * A altura do card vem do texto, por isso a foto fica solta dentro da caixa dela.
   */
  row?: boolean;
}) {
  const sealed = item.kind === "sealed";
  const game = sealed ? (GAME_NAMES[item.game] ?? item.gameLabel) : "";
  const meta = [showGame && game && !item.meta.includes(game) ? game : "", item.meta, item.nameLanguage]
    .filter(Boolean)
    .join(" · ");
  const promo =
    item.kind === "sealed" && item.wasPrice !== undefined && item.wasPrice > item.price
      ? { was: item.wasPrice, label: item.promo }
      : undefined;
  const kits = item.kits ?? [];
  const plan = item.cardPrice !== undefined ? cardPlan(item.cardPrice) : null;
  const bestUnit = kits.reduce((min, k) => Math.min(min, Math.round(k.price / k.units)), item.price);
  const bestSaving = item.price > 0 ? Math.round(((item.price - bestUnit) / item.price) * 100) : 0;
  return (
    <Link
      href={`${sealed ? "/selado" : "/acessorio"}/${item.slug}`}
      onClick={() => trackSelectItem(sealedItem(item))}
      className={`arcade-press sticker animate-rise flex flex-col overflow-hidden rounded-[14px] bg-brand-soft ${row ? "max-sm:flex-row" : ""}`}
    >
      <div className={`relative h-[196px] border-b-4 border-outline ${item.imageURL ? "bg-white p-2" : ""} ${row ? "max-sm:h-auto max-sm:min-h-[132px] max-sm:w-[124px] max-sm:shrink-0 max-sm:border-b-0 max-sm:border-r-4 max-[359px]:w-[104px] max-sm:[&_img]:absolute max-sm:[&_img]:inset-2 max-sm:[&_img]:h-[calc(100%-16px)] max-sm:[&_img]:w-[calc(100%-16px)]" : ""}`}>
        <ArtPlaceholder
          hue="royal"
          angle="45"
          label={sealed ? "FOTO DA CAIXA" : "FOTO DO PRODUTO"}
          imageURL={item.imageURL}
          alt={item.name}
          fit="contain"
          priority={priority}
          sizes={row ? "(min-width: 1024px) 240px, (min-width: 640px) 30vw, 124px" : undefined}
        />
        {item.badge && (
          <span className="absolute left-2 top-2 bg-brand px-1.5 py-1 font-pixel text-[8px] text-white">
            {item.badge}
          </span>
        )}
        {!item.shipsFrom && (
          <span className="absolute bottom-2 right-2 bg-outline px-1.5 py-1 font-pixel text-[8px] text-white">
            {stockLabel(item.qty)}
          </span>
        )}
      </div>

      <div className={`flex flex-1 flex-col gap-1.5 p-4 ${row ? "max-sm:min-w-0 max-sm:gap-1 max-sm:p-3" : ""}`}>
        <h3 className="font-display line-clamp-8 text-base font-bold leading-tight text-outline sm:line-clamp-4 sm:text-xl">
          {item.name}
        </h3>
        <p className="text-xs text-on-soft">{meta}</p>
        {item.shipsFrom && (
          <p className="text-xs font-bold text-royal">
            {preorderCard({ ...item, shipsFrom: item.shipsFrom })}
          </p>
        )}
        {promo?.label && <p className="text-xs font-bold text-royal">{promo.label}</p>}
        {promo && (
          <span className="mt-auto pt-1 text-xs text-on-soft">
            de <span className="line-through">{brl(promo.was)}</span> por
          </span>
        )}
        <span
          className={`${promo ? "" : "mt-auto pt-1 "}font-pixel text-[10px] leading-relaxed text-royal sm:text-[12px] ${row ? "max-sm:text-[12px]" : ""}`}
        >
          <span className="whitespace-nowrap">{brl(item.price)}</span>
          {item.cardPrice !== undefined && <span className="block text-[8px] sm:text-[9px]">NO PIX</span>}
        </span>
        {item.cardPrice !== undefined && (
          <span className="text-xs text-on-soft">
            ou {brl(item.cardPrice)}
            {plan
              ? ` em ${plan.count}x de ${brl(plan.each)} sem juros`
              : ` em até ${CARD_PRICED_INSTALLMENTS}x${SEM_JUROS} no cartão`}
          </span>
        )}
        {bestSaving > 0 && (
          <span className={`mt-2 flex items-center gap-2 rounded-[8px] border-[3px] border-outline bg-brand px-2 py-1.5 text-white ${row ? "max-sm:flex-wrap max-sm:gap-y-1" : ""}`}>
            <span className="shrink-0 font-pixel text-[8px] sm:text-[9px]">KIT -{bestSaving}%</span>
            <span className="text-xs font-bold leading-tight">
              a partir de {brl(bestUnit)} cada
            </span>
          </span>
        )}
      </div>
    </Link>
  );
}
