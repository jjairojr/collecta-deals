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
import BuyBar, { BUY_BAR_BUTTON } from "@/components/product/BuyBar";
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
import { markBuyNowWithOthers } from "@/lib/buy-now-others";
import {
  ALL_IN_CART,
  allInCartButton,
  alreadyInCartText,
  pageStock,
  roomLeft,
  type SeenStock,
} from "@/lib/cart-notice";
import { stockNow } from "@/lib/stock-now";
import { useOutOfView } from "@/lib/use-out-of-view";
import { brl, pixelText } from "@/lib/format";
import { productFreeShippingLine } from "@/lib/free-shipping";
import { gameArtHue, gamePixel } from "@/lib/games";
import { graderOf } from "@/lib/grade";
import { installmentPlan, unitPriceFor, SEM_JUROS, INTEREST_FREE } from "@/lib/payment";
import { LOW_STOCK, stockLabel } from "@/lib/stock";
import { setLabel, setPath } from "@/lib/sets";
import type { SingleDetail } from "@/lib/types";

// G924: a barra fixa do celular, com a mesma marca de medição do selado (barra_selado).
const BAR_LIST = "barra_carta";

export default function SingleDetailView({
  item,
  freeShippingMinBRL = 0,
  rating,
  christmasClosed = false,
  christmasMail = false,
}: {
  item: SingleDetail;
  freeShippingMinBRL?: number;
  /** Lote 257: a linha de estrelas embaixo do título, só com avaliação real da carta. */
  rating?: React.ReactNode;
  /** G835: se o aviso da retirada no Natal aparece, pela conta do servidor. */
  christmasClosed?: boolean;
  /** G869: se o aviso do correio até 24/12 aparece, pela conta do servidor. */
  christmasMail?: boolean;
}) {
  const { add, ensure, lines } = useCart();
  const router = useRouter();
  const going = useRef(false);
  const plan = installmentPlan(unitPriceFor(item, "card"));
  const freeShipping = productFreeShippingLine(freeShippingMinBRL);
  const [chosen, setQty] = useState(1);
  // Lote 158 (G507): o seletor desconta o que já está no carrinho, e a escolha
  // acompanha (escolheu 3, pôs 3 de 4: o seletor volta para 1).
  const inCart = lines.find((l) => lineKey(l) === item.sku)?.qty ?? 0;
  // Lote 300 (G1001): o estoque que voltou no toque vale para o selo, o seletor e o
  // botão, não só no 0, sem perguntar ao servidor de novo. Trocou de carta, volta o da página.
  const [seen, setSeen] = useState<SeenStock | null>(null);
  const stock = pageStock(seen, item.slug, item.qty);
  const room = roomLeft(stock, inCart);
  const qty = Math.max(1, Math.min(chosen, room));
  const [wished, setWished] = useState(false);
  // A carta acabou de ser vendida: a conferência do toque viu 0 (G389).
  const [gone, setGone] = useState(false);
  const soldOut = item.soldOut || gone;
  const checking = useRef(false);
  // Lote 300 (G1001): com o foco no ADICIONAR, TODAS NO CARRINHO não usa disabled.
  const [addFocused, setAddFocused] = useState(false);

  const japanese = isJapanese(item.variant);
  const meta = [item.set, item.number, variantWithoutLanguage(item.variant), item.rarity]
    .filter(Boolean)
    .join(" · ");

  useEffect(() => {
    trackViewItem(singleItem(item));
  }, [item]);

  const addButton = useRef<HTMLButtonElement>(null);
  useEffect(() => watchButton(addButton.current, trackCardButtonView), [item.slug]);
  // G924: com o ADICIONAR da página fora da tela, a barra do selado assume no celular.
  // Esgotada fica sem barra: o SoldOutBox já está no lugar do preço.
  const barOpen = useOutOfView(addButton, `${item.slug}:${soldOut}`) && !soldOut;

  // Confere só esta carta antes de pôr no carrinho. Com 0, a página vira esgotada e
  // se atualiza; sem resposta, segue como antes. Devolve o estoque de agora, se veio.
  const checkStock = async (): Promise<{ ok: boolean; left: number | null }> => {
    if (checking.current) {
      return { ok: false, left: null };
    }
    checking.current = true;
    const left = await stockNow(item.sku, qty);
    checking.current = false;
    if (left !== null) {
      setSeen({ slug: item.slug, left });
    }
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
      meta: [item.set, item.number, item.variant, item.condition]
        .filter(Boolean)
        .join(" · "),
      seller: item.seller.name,
      price: item.price,
      cardPrice: item.cardPrice,
      stock: left ?? stock,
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

  // O ADICIONAR da página e o da barra: confere o estoque e põe a quantidade escolhida.
  // `origin` marca o toque da barra; o da página não manda nenhuma, como sempre.
  const addToCart = async (origin?: string) => {
    const { ok, left } = await checkStock();
    if (ok) {
      addMain(origin, left);
    }
  };

  // COMPRAR AGORA: põe sem somar ao que já estava (fica a maior quantidade) e abre o checkout.
  const buyNow = async () => {
    if (going.current) {
      return;
    }
    const { ok, left } = await checkStock();
    if (ok && addMain(BUY_NOW_LIST, left)) {
      going.current = true;
      // G925: com outros itens no carrinho, o checkout abre o resumo com o aviso.
      markBuyNowWithOthers(lines, item.sku);
      router.push("/checkout");
    }
  };

  return (
    <Container className="py-9">
      <Breadcrumb
        items={[
          {
            label: gamePixel(item.game, item.gameLabel),
            href: `/singles/${item.game}`,
          },
          { label: pixelText(item.set), href: setPath(item.game, item.set) },
          { label: pixelText(item.name) },
        ]}
      />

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
                alt={`${item.name} ${item.number} · ${item.set} · carta ${item.gameLabel}${item.variant ? ` ${item.variant}` : ""}`}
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
            {!soldOut && stock > 0 && stock <= LOW_STOCK && (
              <Badge className="border-2 border-brand bg-outline text-brand">
                {stockLabel(stock)}
              </Badge>
            )}
          </div>

          <h1 className="font-display mt-4 text-4xl font-bold leading-none text-white sm:text-[54px]">
            {item.name} {item.number}
            {item.variant ? ` ${item.variant}` : ""}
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
                  Escura aqui: o botão de compra da carta é rosa, e a linha rosa parecia mais um botão. */}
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
                {room > 0 && <Stepper value={qty} onChange={setQty} max={room} />}
                <button
                  ref={addButton}
                  type="button"
                  onClick={() => room > 0 && addToCart()}
                  onFocus={() => setAddFocused(true)}
                  onBlur={() => setAddFocused(false)}
                  {...allInCartButton(room, addFocused)}
                  // Lote 158 (G507): o leitor de tela diz o mesmo que a tela.
                  aria-label={room === 0 ? "Todas no carrinho" : "Adicionar ao carrinho"}
                  // G984 (Designer, 22/12): TODAS NO CARRINHO pede 235 px; com 220 quebrava em 2 linhas a 390.
                  // A 320 a caixa só tem 232 px: o mínimo não passa dela e a letra desce a 10 px abaixo de 360.
                  className={`arcade-press sticker order-3 ${room === 0 ? "min-w-[min(236px,100%)] whitespace-nowrap max-[359px]:text-[10px]" : "min-w-[220px]"} flex-1 rounded-[10px] bg-brand px-6 py-3.5 font-pixel text-[11px] text-white [--sh:6px] disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-not-allowed aria-disabled:opacity-60 sm:order-2`}
                >
                  {/* G882: no celular só ADICIONAR, numa linha, como no selado e no acessório.
                      Lote 158 (G507): com tudo no carrinho, TODAS NO CARRINHO, desligado. */}
                  {room === 0 ? (
                    ALL_IN_CART
                  ) : (
                    <>
                      ADICIONAR
                      <span className="max-lg:hidden"> AO CARRINHO</span>
                    </>
                  )}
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
                <button
                  type="button"
                  onClick={buyNow}
                  aria-label="Comprar agora e ir para o checkout"
                  className={`order-4 basis-full ${BUY_NOW_BUTTON}`}
                  style={{ ["--sh" as string]: "6px" }}
                >
                  COMPRAR AGORA
                </button>
              </div>
              {inCart > 0 && (
                <p className="mt-2 flex flex-wrap items-center gap-x-3 text-[13px] text-brand-soft">
                  {alreadyInCartText(inCart)}
                  <Link href="/carrinho" className="inline-flex min-h-11 items-center font-pixel text-[10px] underline">
                    VER CARRINHO
                  </Link>
                </p>
              )}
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
      {barOpen && (
        <BuyBar
          title={item.name}
          price={brl(item.price)}
          priceNote={item.cardPrice !== undefined ? "no Pix" : undefined}
        >
          {/* Com tudo no carrinho (Lote 158, G507), a barra leva ao carrinho em vez de um botão
              desligado: TODAS NO CARRINHO não cabe ao lado do preço a 360 px. A página segue desligada. */}
          {room === 0 ? (
            <Link href="/carrinho" aria-label="Todas no carrinho. Ver carrinho" className={BUY_BAR_BUTTON}>
              VER CARRINHO
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => addToCart(BAR_LIST)}
              aria-label="Adicionar ao carrinho"
              className={BUY_BAR_BUTTON}
            >
              ADICIONAR
            </button>
          )}
        </BuyBar>
      )}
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
