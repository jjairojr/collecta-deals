"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { singleItem, trackAddToCart, trackSelectItem } from "@/lib/analytics";
import { useCart } from "@/lib/cart";
import { lineKey } from "@/lib/cart-add";
import { stockNow } from "@/lib/stock-now";
import { brl } from "@/lib/format";
import { isJapanese, JAPANESE, variantWithoutLanguage } from "@/lib/card-language";
import { GAME_NAMES, gameArtHue } from "@/lib/games";
import ArtPlaceholder from "@/components/ui/ArtPlaceholder";
import { singleToCartLine } from "@/lib/cart-lines";
import { installmentPlan, unitPriceFor, INTEREST_FREE } from "@/lib/payment";
import { stockLabel } from "@/lib/stock";
import { cardDisplayName, cleanCard, numberHasSet } from "@/lib/titles";
import type { Single } from "@/lib/types";

// Grid item used across Home (featured) and Browse. The whole card links to the
// product page; the + ADICIONAR chip adds to the cart without navigating.
export default function SingleCard({
  item,
  showLanguage = false,
  hideSet = false,
  priority = false,
  showGame = false,
  compact = false,
}: {
  item: Single;
  showLanguage?: boolean;
  /** Lote 186 (G601): um dos 2 primeiros da lista, na 1ª tela do celular: a foto carrega já, sem esperar. */
  priority?: boolean;
  /** Busca que mistura jogos (G626, G672): o nome do jogo vem numa linha só dele, abaixo do número. */
  showGame?: boolean;
  /** Na página de uma coleção o nome dela já está no título: a linha fica só com o número e a versão. */
  hideSet?: boolean;
  /** Lote 234 (G460): nas listas, no celular, a foto corta embaixo para o preço caber na 1ª tela. */
  compact?: boolean;
}) {
  const { add, toastNear, lines } = useCart();
  const button = useRef<HTMLButtonElement>(null);
  const router = useRouter();
  // Quem monta coleção pega várias cartas: a lista mostra o que já está no carrinho, e
  // o toque leva ao carrinho em vez de pôr outra unidade sem querer.
  const inCart = lines.find((l) => lineKey(l) === lineKey(item))?.qty ?? 0;
  const plan = installmentPlan(unitPriceFor(item, "card"));
  // Lote 181: o nome sem os parênteses que a linha de baixo já diz, e o número com o total.
  // A sigla sai da linha quando o número já começa com ela ("OP17-040-TR · Treasure Rare").
  const number = cleanCard(item).number;
  const showSet = !hideSet && !numberHasSet(item);
  const game = showGame ? (GAME_NAMES[item.game] ?? item.gameLabel) : "";
  const rest = [showSet ? item.set : "", variantWithoutLanguage(item.variant)].filter(Boolean).join(" · ");
  // A lista pode ter uns minutos: o toque confere só esta carta (G389).
  const [state, setState] = useState<"idle" | "checking" | "gone">("idle");

  const onAdd = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (state !== "idle") {
      return;
    }
    // Já no carrinho: o toque só leva ao carrinho, que confere o estoque por conta própria (lote 119).
    if (inCart > 0) {
      router.push("/carrinho");
      return;
    }
    setState("checking");
    const left = await stockNow(item.sku);
    if (left === 0) {
      setState("gone");
      router.refresh();
      return;
    }
    setState("idle");
    const line = singleToCartLine(item);
    toastNear({ where: "photos", button: button.current });
    // At the stock cap the tap changes nothing, so it is not an add to cart.
    if (add(left === null ? line : { ...line, stock: left }) > 0) {
      trackAddToCart(singleItem(item));
    }
  };
  const gone = state === "gone";

  return (
    <Link
      href={`/carta/${item.slug}`}
      onClick={() => trackSelectItem(singleItem(item))}
      className="arcade-press sticker animate-rise flex flex-col overflow-hidden rounded-[14px] bg-surface"
    >
      {/* min-h-0: sem ele a foto não encolhe, porque a imagem empurra a caixa. */}
      <div data-foto className={`relative aspect-[5/7] border-b-4 border-outline ${compact ? "max-sm:aspect-[6/7] max-sm:min-h-0 max-sm:[&_img]:object-top" : ""}`}>
        <ArtPlaceholder
          hue={gameArtHue(item.game)}
          angle="90"
          label="FOTO DA CARTA"
          imageURL={item.imageURL}
          alt={`${item.name} ${item.number} · ${item.set} · carta ${item.gameLabel}`}
          priority={priority}
        />
        {item.grade && (
          <span className="absolute left-2 top-2 bg-outline px-1.5 py-1 font-pixel text-[8px] text-brand-soft">
            {item.grade}
          </span>
        )}
        {showLanguage && item.language && (
          <span className="absolute right-2 top-2 bg-white px-1.5 py-1 font-pixel text-[8px] text-outline">
            {item.language}
          </span>
        )}
        {/* Lote 145 (G458): NM é quase tudo e fica sem selo; carta com uso mostra a sigla. */}
        {!item.grade && item.condition !== "NM" && (
          <span className="absolute bottom-2 left-2 bg-white px-1.5 py-1 font-pixel text-[8px] text-outline">
            {item.condition}
          </span>
        )}
        <span className="absolute bottom-2 right-2 bg-outline px-1.5 py-1 font-pixel text-[8px] text-white">
          {gone ? "ESGOTADO" : stockLabel(item.qty)}
        </span>
      </div>

      <div className={`flex flex-1 flex-col gap-2 p-3.5 ${compact ? "max-sm:pt-2.5" : ""}`}>
        <div className="min-w-0">
          <h3 className={`font-display line-clamp-3 min-h-[2.4em] text-[17px] font-bold leading-[1.2] text-white sm:line-clamp-2 sm:text-[19px] ${compact ? "max-sm:min-h-0" : ""}`}>
            {cardDisplayName(item)}
          </h3>
          {/* O idioma e o número vêm primeiro e nunca são cortados: quem monta coleção procura
              pelo número. Em cartão estreito, só o fim da linha (coleção e versão) some. */}
          <p className="flex min-w-0 text-xs text-muted">
            <span className="shrink-0 whitespace-nowrap">
              {isJapanese(item.variant) && <strong className="text-white">{`${JAPANESE}\u00a0·\u00a0`}</strong>}
              {number}
            </span>
            {rest && (
              // O espaço antes do ponto é fixo: no começo de um item flex, um espaço comum some.
              <span className="min-w-0 truncate">{number ? `\u00a0· ${rest}` : rest}</span>
            )}
          </p>
          {/* Na linha de cima o nome do jogo tirava a coleção e a versão no celular (G672). */}
          {game && <p className="truncate text-xs text-muted">{game}</p>}
        </div>

        <div className={`mt-auto flex flex-col gap-2 pt-1 ${compact ? "max-sm:pt-0" : ""}`}>
          <span className="font-pixel text-[10px] leading-relaxed text-brand sm:text-[12px]">
            <span className="whitespace-nowrap">{brl(item.price)}</span>
            {item.cardPrice !== undefined && <span className="block text-[8px] sm:text-[9px]">NO PIX</span>}
          </span>
          {plan && INTEREST_FREE ? (
            <span className="-mt-1 text-[11px] text-muted">
              ou {plan.count}x de {brl(plan.each)} sem juros
            </span>
          ) : (
            item.cardPrice !== undefined && (
              <span className="-mt-1 text-[11px] text-muted">ou {brl(item.cardPrice)} no cartão</span>
            )
          )}
          <button
            ref={button}
            type="button"
            onClick={onAdd}
            aria-label={
              gone
                ? `${item.name} esgotou`
                : inCart > 0
                  ? `${item.name}: ${inCart} no carrinho. Ver o carrinho`
                  : `Adicionar ${item.name} ao carrinho`
            }
            aria-disabled={gone || undefined}
            aria-busy={state === "checking" || undefined}
            className={`sticker flex min-h-[44px] w-full flex-wrap items-center justify-center gap-x-1 gap-y-0.5 rounded-[8px] px-1 py-1.5 font-pixel text-[9px] leading-tight [--sh:3px] ${
              gone
                ? "bg-outline text-faint"
                : inCart > 0
                  ? "arcade-press bg-brand-soft text-outline"
                  : "arcade-press bg-royal text-white"
            }`}
          >
            {/* Em cartão estreito, a quantidade desce para a segunda linha do botão. */}
            {gone ? (
              "ESGOTADO"
            ) : inCart > 0 ? (
              <>
                <span>NO CARRINHO</span>
                <span>({inCart})</span>
              </>
            ) : (
              "+ ADICIONAR"
            )}
          </button>
        </div>
      </div>
    </Link>
  );
}
