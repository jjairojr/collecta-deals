"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import ChristmasClosedNote from "@/components/chrome/ChristmasClosedNote";
import { Heart } from "lucide-react";
import Container from "@/components/ui/Container";
import Breadcrumb from "@/components/ui/Breadcrumb";
import ArtPlaceholder from "@/components/ui/ArtPlaceholder";
import Stepper from "@/components/ui/Stepper";
import SoldOutBox from "@/components/product/SoldOutBox";
import ReturnLine from "@/components/product/ReturnLine";
import type { SoldOutBanner, SoldOutNext } from "@/lib/sold-out-next";
import FreeShippingNote from "@/components/product/FreeShippingNote";
import FreeShippingLine from "@/components/product/FreeShippingLine";
import { BUY_NOW_BUTTON, BUY_NOW_LIST } from "@/components/product/BuyNow";
import {
  singleItem,
  trackAddToCart,
  trackAddToWishlist,
  trackCardButtonView,
  trackViewItem,
} from "@/lib/analytics";
import { watchButton } from "@/lib/card-button";
import { useCart } from "@/lib/cart";
import {
  isJapanese,
  JAPANESE,
  JAPANESE_TOURNAMENT_NOTE,
  showsJapaneseNote,
  variantWithoutLanguage,
} from "@/lib/card-language";
import { lineKey } from "@/lib/cart-add";
import { stockNow } from "@/lib/stock-now";
import { brl } from "@/lib/format";
import { singleFreeShippingLine } from "@/lib/single-free-shipping";
import { gameArtHue } from "@/lib/games";
import { cardName, cardProductName } from "@/lib/card-name";
import { graderOf, keepGradeTogether } from "@/lib/grade";
import { installmentPlan, unitPriceFor, SEM_JUROS, INTEREST_FREE } from "@/lib/payment";
import { capNote, stockLabel } from "@/lib/stock";
import { setLabel } from "@/lib/sets";
import { cardTrailCrumbs } from "@/lib/card-trail";
import type { SingleDetail } from "@/lib/types";

export default function SingleDetailView({
  item,
  freeShippingMinBRL = 0,
  rating,
  christmasClosed = false,
  christmasMail = false,
  soldOutNext,
  soldOutBanner,
  setHref,
}: {
  item: SingleDetail;
  freeShippingMinBRL?: number;
  /** Lote 257: a linha de estrelas embaixo do título, só com avaliação real da carta. */
  rating?: React.ReactNode;
  /** G835: se o aviso da retirada no Natal aparece, pela conta do servidor. */
  christmasClosed?: boolean;
  /** G869: se o aviso do correio até 24/12 aparece, pela conta do servidor. */
  christmasMail?: boolean;
  /** Lote 247: na esgotada, o botão de compra antes do WhatsApp (outra versão ou outras cartas). */
  soldOutNext?: SoldOutNext;
  /** G1193: a carta esgotada com outra versão à venda ganha uma faixa no alto, só no celular. */
  soldOutBanner?: SoldOutBanner;
  /** G1126: o link da coleção na trilha (cardSetHref); null quando a coleção não tem carta à venda. */
  setHref: string | null;
}) {
  const { add, ensure, lines } = useCart();
  const router = useRouter();
  const going = useRef(false);
  const plan = installmentPlan(unitPriceFor(item, "card"));
  const freeShipping = singleFreeShippingLine(freeShippingMinBRL, item.price);
  const [qty, setQty] = useState(1);
  const [wished, setWished] = useState(false);
  // A carta acabou de ser vendida: a conferência do toque viu 0 (G389).
  const [gone, setGone] = useState(false);
  const soldOut = item.soldOut || gone;
  const checking = useRef(false);

  const japanese = isJapanese(item.variant);
  const meta = [item.set, item.number, variantWithoutLanguage(item.variant), item.rarity]
    .filter(Boolean)
    .join(" · ");

  useEffect(() => {
    trackViewItem(singleItem(item));
  }, [item]);

  const addButton = useRef<HTMLButtonElement>(null);
  useEffect(() => watchButton(addButton.current, trackCardButtonView), [item.slug]);

  // Confere só esta carta antes de pôr no carrinho. Com 0, a página vira esgotada e
  // se atualiza; sem resposta, segue como antes. Devolve o estoque de agora, se veio.
  const checkStock = async (): Promise<{ ok: boolean; left: number | null }> => {
    if (checking.current) {
      return { ok: false, left: null };
    }
    checking.current = true;
    const left = await stockNow(item.sku, qty);
    checking.current = false;
    if (left === 0) {
      setGone(true);
      router.refresh();
      return { ok: false, left };
    }
    return { ok: true, left };
  };

  // Devolve se a carta está no carrinho depois do toque (entrou agora ou já estava no limite).
  const addMain = (origin?: string, left: number | null = null): boolean => {
    const line = {
      slug: item.slug,
      sku: item.sku,
      kind: "single" as const,
      name: item.name,
      // G1162: no carrinho e no aviso, o mesmo nome do h1.
      title: cardName(item),
      meta: [item.set, item.number, item.variant, item.condition]
        .filter(Boolean)
        .join(" · "),
      seller: item.seller.name,
      price: item.price,
      cardPrice: item.cardPrice,
      stock: left ?? item.qty,
      imageURL: item.imageURL,
    };
    // COMPRAR AGORA não soma de novo: deixa a maior entre o carrinho e a escolha (lote 111).
    const added = (origin === BUY_NOW_LIST ? ensure : add)(line, qty);
    // What went in the cart, not what was asked (the stock may cut it).
    if (added > 0) {
      trackAddToCart(singleItem(item, added), origin);
    }
    return added > 0 || lines.some((l) => lineKey(l) === lineKey(line));
  };

  // COMPRAR AGORA: põe sem somar ao que já estava (fica a maior quantidade) e abre o checkout.
  const buyNow = async () => {
    if (going.current) {
      return;
    }
    const { ok, left } = await checkStock();
    if (ok && addMain(BUY_NOW_LIST, left)) {
      going.current = true;
      router.push("/checkout");
    }
  };

  return (
    <Container className="py-9">
      <Breadcrumb items={cardTrailCrumbs(item, setHref)} />

      {/* G1193: no celular, a caixa ESGOTADO fica mais de uma tela abaixo da foto. A faixa leva
          à mesma versão do botão dela. A partir de 1024 a caixa já está na 1ª tela: sem faixa. */}
      {soldOut && soldOutBanner && (
        <Link
          href={soldOutBanner.href}
          className="sticker mt-4 flex min-h-[48px] items-center justify-between gap-3 rounded-[10px] border-2 border-brand-soft bg-surface px-4 py-3 text-[14px] leading-snug text-white [--sh:4px] lg:hidden"
        >
          <span>
            <strong>Esta esgotou.</strong> A {soldOutBanner.version} está à venda por {soldOutBanner.price} no Pix.
          </span>
          <span className="font-pixel shrink-0 text-[11px] text-brand-soft">VER ›</span>
        </Link>
      )}

      <div className="mt-6 grid gap-10 lg:grid-cols-[.9fr_1.1fr]">
        {/* Left — gallery */}
        <div className="min-w-0">
          <div
            className="sticker sticker-5 rounded-[18px] bg-brand p-6"
            style={{ ["--sh" as string]: "8px" }}
          >
            <div className="relative aspect-[5/7] overflow-hidden rounded-[8px] border-4 border-outline">
              <ArtPlaceholder
                hue={gameArtHue(item.game)}
                angle="90"
                label={
                  item.grade
                    ? `FOTO REAL DA CARTA\nSLAB ${graderOf(item.grade)}`
                    : "FOTO REAL DA CARTA"
                }
                imageURL={item.imageURL}
                alt={cardProductName(item)}
                priority
                sizes="(min-width: 1024px) 520px, 90vw"
              />
            </div>
          </div>
        </div>

        {/* Right — buy */}
        <div className="min-w-0">
          <div className="flex flex-wrap gap-2">
            {item.grade && (
              <Badge className="bg-brand-soft text-outline">
                {item.grade}
                {/^PSA\s*10$/i.test(item.grade) ? " GEM MT" : ""}
              </Badge>
            )}
            {item.language && (
              <Badge className="bg-royal text-white">{item.language}</Badge>
            )}
            {/* G1074: o estoque aparece sempre que há: "RESTAM 3" até 3, "4 UN" de 4 em diante. */}
            {!soldOut && item.qty > 0 && (
              <Badge className="border-2 border-brand bg-outline text-brand">
                {stockLabel(item.qty)}
              </Badge>
            )}
          </div>

          {/* G1018 R1: a slab leva a nota ("PSA 10", sem "GEM MT"), como o título. O selo fica.
              G1028: "PSA" e "10" não quebram de linha no h1. G1110: o nome limpo, sem o acabamento. */}
          <h1 className="font-display mt-4 text-4xl font-bold leading-none text-white sm:text-[54px]">
            {keepGradeTogether(cardName(item))}
          </h1>
          {rating}
          <p className="mt-3 text-base text-muted">
            {meta}
            {japanese && <strong className="text-white"> · {JAPANESE}</strong>}
          </p>
          {showsJapaneseNote(item) && (
            <p className="mt-1 text-sm leading-6 text-muted">{JAPANESE_TOURNAMENT_NOTE}</p>
          )}

          {soldOut ? (
            <SoldOutBox
              name={`${item.name} ${item.number}${item.variant ? ` ${item.variant}` : ""}`}
              price={item.price}
              path={`/carta/${item.slug}`}
              next={soldOutNext}
            />
          ) : (
            <div
              className="sticker mt-6 rounded-[14px] bg-surface p-6 max-lg:flex max-lg:flex-col"
              style={{ ["--sh" as string]: "6px" }}
            >
              <div className="flex flex-wrap items-baseline gap-3">
                <span className="font-pixel text-[22px] text-brand sm:text-[34px]">
                  {brl(item.price)}
                </span>
                {item.wasPrice && (
                  <span className="text-sm text-faint line-through">
                    {brl(item.wasPrice)}
                  </span>
                )}
              </div>
              {item.cardPrice !== undefined && (
                <p className="mt-2 text-[13px] text-muted">
                  no Pix · ou <strong className="text-white">{brl(item.cardPrice)}</strong> no cartão
                  {plan && INTEREST_FREE
                    ? `, em ${plan.count}x de ${brl(plan.each)} sem juros`
                    : ` em até 6x${SEM_JUROS}`}
                </p>
              )}
              {/* Lote 164: a linha do frete grátis colada no preço, antes do botão também no
                  celular (a caixa Entrega desce para depois dele). Some só sem mínimo, em qualquer preço.
                  G1120: com o Pix da carta no mínimo, diz "nesta carta". Escura aqui: o botão de compra da carta é rosa, e a linha rosa parecia mais um botão. */}
              {freeShipping && <FreeShippingLine text={freeShipping} tone="escuro" />}
              <div className="max-lg:order-1 max-lg:mt-2">
                <FreeShippingNote
                  minBRL={freeShippingMinBRL}
                  christmasClosed={christmasClosed}
                  christmasMail={christmasMail}
                />
              </div>
              {item.marketAvg && (
                <p className="mt-2 text-[13px] text-muted">
                  média de mercado {brl(item.marketAvg)}
                </p>
              )}

              <div className="mt-5 flex flex-wrap items-stretch gap-3">
                <Stepper value={qty} onChange={setQty} max={item.qty} capNote={capNote(item.qty)} />
                <button
                  ref={addButton}
                  type="button"
                  onClick={async () => {
                    const { ok, left } = await checkStock();
                    if (ok) {
                      addMain(undefined, left);
                    }
                  }}
                  aria-label="Adicionar ao carrinho"
                  className="arcade-press sticker order-3 min-w-[220px] flex-1 rounded-[10px] bg-brand px-6 py-3.5 font-pixel text-[11px] text-white [--sh:6px] sm:order-2"
                >
                  {/* G882: no celular só ADICIONAR, numa linha, como no selado e no acessório. */}
                  ADICIONAR
                  <span className="max-lg:hidden"> AO CARRINHO</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!wished) {
                      trackAddToWishlist(singleItem(item));
                    }
                    setWished((w) => !w);
                  }}
                  aria-label="Adicionar à lista de desejos"
                  aria-pressed={wished}
                  className="order-2 grid w-14 place-items-center rounded-[10px] border-4 border-brand-soft py-2.5 text-brand-soft sm:order-3"
                >
                  <Heart className={`h-5 w-5 ${wished ? "fill-brand-soft" : ""}`} />
                </button>
                {/* G1074: no teto, a linha explica o + cinza. O Stepper já lê o texto para o leitor de tela. */}
                {qty >= item.qty && (
                  <p aria-hidden="true" className="order-2 -mt-1 basis-full text-[13px] leading-5 text-muted sm:order-3">
                    Temos <strong className="text-white">{item.qty}</strong> no estoque.
                  </p>
                )}
                <button
                  type="button"
                  onClick={buyNow}
                  aria-label="Comprar agora e ir para o checkout"
                  className={`order-4 basis-full ${BUY_NOW_BUTTON}`}
                  style={{ ["--sh" as string]: "6px" }}
                >
                  COMPRAR AGORA
                </button>
                {/* G1319: depois do COMPRAR AGORA; o gap de 12 px já separa. */}
                <ReturnLine sealed={false} className="order-5 -mt-0.5 basis-full" />
              </div>
            </div>
          )}

          {/* Seller bar */}
          <div
            className="sticker mt-5 flex items-center gap-4 rounded-[14px] bg-royal px-5 py-4"
            style={{ ["--sh" as string]: "6px" }}
          >
            <Image
              unoptimized
              src="/mascot.png"
              alt=""
              width={48}
              height={50}
              className="h-12 w-12 shrink-0 rounded-full border-2 border-outline object-cover"
            />
            <div className="min-w-0">
              <div className="font-display text-xl font-bold leading-none text-white">
                {item.seller.name}
              </div>
              <div className="mt-1 font-pixel text-[9px] text-brand-soft">
                CARTAS CONFERIDAS UMA A UMA
              </div>
            </div>
          </div>

          <p className="mt-6 text-[14px] leading-relaxed text-muted">
            {item.name} ({item.number}) é uma carta original de {item.gameLabel} da coleção{" "}
            {setLabel(item.game, item.set)},{japanese ? " em japonês," : ""}{item.variant ? ` versão ${item.variant},` : ""} em
            condição {item.condition}, conferida uma a uma antes do envio. Pague por Pix ou cartão em até 6x{SEM_JUROS},
            receba em todo o Brasil ou retire na loja em Goiânia.
            {soldOut ? " No momento está esgotada: pergunte no WhatsApp se vai chegar de novo." : ""}
            <ChristmasClosedNote className="mt-2 font-bold text-white" />
          </p>
        </div>
      </div>
    </Container>
  );
}

function Badge({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span className={`px-2.5 py-1.5 font-pixel text-[8px] ${className}`}>
      {children}
    </span>
  );
}
