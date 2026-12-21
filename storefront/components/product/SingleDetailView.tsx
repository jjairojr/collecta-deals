"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import ChristmasClosedNote from "@/components/chrome/ChristmasClosedNote";
import { Heart } from "lucide-react";
import Container from "@/components/ui/Container";
import Breadcrumb from "@/components/ui/Breadcrumb";
import ArtPlaceholder from "@/components/ui/ArtPlaceholder";
import ArtViewer from "@/components/ui/ArtViewer";
import { fullPhoto } from "@/components/ui/fullPhoto";
import Stepper from "@/components/ui/Stepper";
import BuyBar, { BUY_BAR_BUTTON } from "@/components/product/BuyBar";
import SoldOutBox from "@/components/product/SoldOutBox";
import FreeShippingNote from "@/components/product/FreeShippingNote";
import FreeShippingLine from "@/components/product/FreeShippingLine";
import { BUY_NOW_BUTTON, BUY_NOW_LIST } from "@/components/product/BuyNow";
import {
  singleItem,
  trackAddToCart,
  trackAddToWishlist,
  trackCardButtonView,
  trackViewItem,
  trackWhatsAppContact,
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
import { tapLock } from "@/lib/tap-lock";
import { conditionLabel } from "@/lib/condition";
import { brl, pixelText } from "@/lib/format";
import { productFreeShippingLine } from "@/lib/free-shipping";
import { gameArtHue, gamePixel } from "@/lib/games";
import { graderOf } from "@/lib/grade";
import { installmentPlan, unitPriceFor, SEM_JUROS, INTEREST_FREE } from "@/lib/payment";
import { LOW_STOCK, stockLabel } from "@/lib/stock";
import { setLabel, setPath } from "@/lib/sets";
import { cleanCard } from "@/lib/titles";
import type { SingleDetail } from "@/lib/types";
import { useOutOfView } from "@/lib/use-out-of-view";
import { restockURL } from "@/lib/whatsapp";

/** A marca do add_to_cart da barra de baixo do celular, como a do selado. */
const BAR_LIST = "barra_carta";

export default function SingleDetailView({
  item,
  freeShippingMinBRL = 0,
  rating,
  christmasClosed = false,
}: {
  item: SingleDetail;
  freeShippingMinBRL?: number;
  /** Lote 257: a linha de estrelas embaixo do título, só com avaliação real da carta. */
  rating?: React.ReactNode;
  /** G835: se o aviso da retirada no Natal aparece, pela conta do servidor. */
  christmasClosed?: boolean;
}) {
  const { add, ensure, lines } = useCart();
  const router = useRouter();
  const going = useRef(false);
  const plan = installmentPlan(unitPriceFor(item, "card"));
  const freeShipping = productFreeShippingLine(freeShippingMinBRL);
  const [qty, setQty] = useState(1);
  const [wished, setWished] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);
  // Lote 145: nome limpo e número uma vez só, para a barra de baixo, o WhatsApp e a foto inteira.
  const card = cleanCard(item);
  const heading = `${card.name} ${card.number}`.trim();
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
  // Lote 145 (G456): fora da tela, a barra de baixo do celular assume o botão da página.
  const askButton = useRef<HTMLAnchorElement>(null);
  const barOpen = useOutOfView(soldOut ? askButton : addButton, `${item.slug}:${soldOut}`);
  // Um toque por vez, e a barra segue travada 1,5 s depois de pôr: o toque duplo não põe 2.
  const barTap = useRef(tapLock()).current;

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

  // ADICIONAR da barra: o mesmo caminho do botão da página, um toque por vez.
  const addFromBar = () =>
    barTap(async () => {
      const { ok, left } = await checkStock();
      if (ok) {
        addMain(BAR_LIST, left);
      }
      return ok;
    });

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
            className="sticker sticker-5 rounded-[18px] bg-brand p-6 max-lg:p-3"
            style={{ ["--sh" as string]: "8px" }}
          >
            {/* Lote 145: no celular a foto tem no máximo 260 px de altura, para o nome subir. */}
            <div className="relative aspect-[5/7] max-lg:mx-auto max-lg:max-w-[185px] overflow-hidden rounded-[8px] border-4 border-outline">
              <ArtPlaceholder
                hue={gameArtHue(item.game)}
                angle="90"
                label={
                  item.grade
                    ? `FOTO EM BREVE\nSLAB ${graderOf(item.grade)}`
                    : "FOTO EM BREVE"
                }
                imageURL={item.imageURL}
                alt={`${item.name} ${item.number} · ${item.set} · carta ${item.gameLabel}${item.variant ? ` ${item.variant}` : ""}`}
                priority
                sizes="(min-width: 1024px) 520px, 90vw"
              />
              {/* Lote 145: a foto ficou menor no celular; o toque abre ela inteira, como no selado. */}
              {item.imageURL && (
                <button
                  type="button"
                  onClick={() => setPhotoOpen(true)}
                  aria-label={`Ver a foto inteira de ${card.name}`}
                  className="absolute inset-0 lg:hidden"
                />
              )}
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
            {!item.grade && item.condition && (
              <Badge className="border-2 border-white bg-outline uppercase text-white">
                {conditionLabel(item.condition)}
              </Badge>
            )}
            {!soldOut && item.qty > 0 && item.qty <= LOW_STOCK && (
              <Badge className="border-2 border-brand bg-outline text-brand">
                {stockLabel(item.qty)}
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
              buttonRef={askButton}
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
                {item.cardPrice !== undefined && (
                  <span className="font-pixel text-[9px] text-brand-soft">NO PIX</span>
                )}
                {item.wasPrice && (
                  <span className="text-sm text-faint line-through">
                    {brl(item.wasPrice)}
                  </span>
                )}
              </div>
              {item.cardPrice !== undefined && (
                <p className="mt-2 text-[13px] text-muted">
                  {/* Lote 145 (G459): a mesma frase do selado. */}
                  ou <strong className="text-white">{brl(item.cardPrice)}</strong>
                  {plan && INTEREST_FREE
                    ? ` em ${plan.count}x de ${brl(plan.each)} sem juros`
                    : ` em até 6x${SEM_JUROS} no cartão`}
                </p>
              )}
              {/* Lote 164: a linha do frete grátis colada no preço, antes do botão também no
                  celular (a caixa Entrega desce para depois dele). Some só sem mínimo, em qualquer preço.
                  Escura aqui: o botão de compra da carta é rosa, e a linha rosa parecia mais um botão. */}
              {freeShipping && <FreeShippingLine text={freeShipping} tone="escuro" />}
              <div className="max-lg:order-1 max-lg:mt-2">
                <FreeShippingNote minBRL={freeShippingMinBRL} christmasClosed={christmasClosed} />
              </div>
              {item.marketAvg && (
                <p className="mt-2 text-[13px] text-muted">
                  média de mercado {brl(item.marketAvg)}
                </p>
              )}

              <div className="mt-5 flex flex-wrap items-stretch gap-3">
                <Stepper value={qty} onChange={setQty} max={item.qty} />
                <button
                  ref={addButton}
                  type="button"
                  onClick={async () => {
                    const { ok, left } = await checkStock();
                    if (ok) {
                      addMain(undefined, left);
                    }
                  }}
                  className="arcade-press sticker order-3 min-w-[220px] flex-1 rounded-[10px] bg-brand px-6 py-3.5 font-pixel text-[11px] text-white [--sh:6px] max-[389px]:px-3 sm:order-2"
                >
                  {/* Lote 145 (QA 21/12): a 360 o botão tem 264 px; com px-6 e a borda sobram 208 px,
                      e as 21 letras a 10 px pedem 210. Com px-3 sobram 232 px, numa linha só.
                      Até 389 px fica o px-3: a 375, com as letras a 11 px, o px-6 deixaria 223 px para 231. */}
                  <span className="max-[374px]:text-[10px]">ADICIONAR AO CARRINHO</span>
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
      {barOpen &&
        (soldOut ? (
          <BuyBar title={`${card.name} ${card.number}`} price="Esgotado">
            <a
              href={restockURL(heading, `/carta/${item.slug}`)}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackWhatsAppContact("avise_me")}
              aria-label="Perguntar no WhatsApp"
              className={BUY_BAR_BUTTON}
            >
              PERGUNTAR
            </a>
          </BuyBar>
        ) : (
          <BuyBar
            title={`${card.name} ${card.number}`}
            price={brl(item.price)}
            priceNote={item.cardPrice !== undefined ? "no Pix" : undefined}
          >
            <button type="button" onClick={addFromBar} aria-label="Adicionar ao carrinho" className={BUY_BAR_BUTTON}>
              ADICIONAR
            </button>
          </BuyBar>
        ))}
      {photoOpen && item.imageURL && (
        <ArtViewer src={fullPhoto(item.imageURL)} alt={heading} onClose={() => setPhotoOpen(false)} />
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
