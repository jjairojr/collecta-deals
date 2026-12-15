"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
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
} from "@/lib/card-language";
import { lineKey } from "@/lib/cart-add";
import { endTap, tapLives, type Tap } from "@/lib/first-tap";
import { useFirstTap } from "@/lib/use-first-tap";
import { stockNow } from "@/lib/stock-now";
import { conditionLabel } from "@/lib/condition";
import { brl, brlTogether, pixelText } from "@/lib/format";
import { productFreeShippingLine } from "@/lib/free-shipping";
import { gameArtHue, gamePixel } from "@/lib/games";
import { graderOf } from "@/lib/grade";
import { installmentPlan, unitPriceFor, SEM_JUROS, INTEREST_FREE } from "@/lib/payment";
import { LOW_STOCK, stockLabel } from "@/lib/stock";
import { setPath } from "@/lib/sets";
import { cardCollectionName, cardHeading, cleanCard, collectionNamed } from "@/lib/titles";
import type { SingleDetail } from "@/lib/types";
import { useOutOfView } from "@/lib/use-out-of-view";
import { restockURL } from "@/lib/whatsapp";

/** A marca do add_to_cart da barra de baixo do celular, como a do selado. */
const BAR_LIST = "barra_carta";

export default function SingleDetailView({ item, freeShippingMinBRL = 0 }: { item: SingleDetail; freeShippingMinBRL?: number }) {
  const { add, ensure, toastNear, lines } = useCart();
  const router = useRouter();
  const going = useRef(false);
  const plan = installmentPlan(unitPriceFor(item, "card"));
  const freeShipping = productFreeShippingLine(freeShippingMinBRL);
  const [qty, setQty] = useState(1);
  const [wished, setWished] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);
  // Lote 233 (G734): a foto que não carregou. Sem foto na tela, não há o que abrir.
  const [brokenPhoto, setBrokenPhoto] = useState<string>();
  // A carta acabou de ser vendida: a conferência do toque viu 0 (G389).
  const [gone, setGone] = useState(false);
  const soldOut = item.soldOut || gone;

  const japanese = isJapanese(item.variant);
  // Lote 181: o h1 já diz nome, número e variante; a linha de baixo diz a coleção, com o
  // mesmo nome do título da aba ("Reinado Delta (DLR)").
  const card = cleanCard(item);
  const slabVersion = card.variant.replace(/\bcert\s*\d+\b/gi, "").replace(/\s+/g, " ").trim();
  const collection = cardCollectionName(item);
  const meta = [collection, item.rarity].filter(Boolean).join(" · ");

  useEffect(() => {
    trackViewItem(singleItem(item));
  }, [item]);

  const addButton = useRef<HTMLButtonElement>(null);
  const buyButton = useRef<HTMLButtonElement>(null);
  useEffect(() => watchButton(addButton.current, trackCardButtonView), [item.slug]);
  // Lote 145 (G456): fora da tela, a barra de baixo do celular assume o botão da página.
  const askButton = useRef<HTMLAnchorElement>(null);
  const barOpen = useOutOfView(soldOut ? askButton : addButton, `${item.slug}:${soldOut}`);
  const barBusy = useRef(false);
  // ADICIONAR, COMPRAR AGORA e a barra põem a mesma carta no carrinho, cada um depois da sua
  // conferência. Vale o último toque, com a quantidade dele: os de antes não põem de novo.
  const turn = useRef(0);

  // Confere só esta carta antes de pôr no carrinho. Com 0, a página vira esgotada e
  // se atualiza; sem resposta, segue como antes. Devolve o estoque de agora, se veio.
  const checkStock = async (): Promise<{ ok: boolean; left: number | null }> => {
    const left = await stockNow(item.sku, qty);
    if (left === 0) {
      setGone(true);
      router.refresh();
      return { ok: false, left };
    }
    return { ok: true, left };
  };

  // ADICIONAR da barra: o mesmo caminho do botão da página, um toque por vez.
  const addFromBar = async () => {
    if (barBusy.current) {
      return;
    }
    barBusy.current = true;
    const mine = ++turn.current;
    const { ok, left } = await checkStock();
    if (ok && mine === turn.current) {
      addMain(BAR_LIST, left);
    }
    barBusy.current = false;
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
      stock: left ?? item.qty,
      imageURL: item.imageURL,
    };
    // Da barra, o aviso fica no lugar dele, logo acima dela.
    if (origin !== BAR_LIST) {
      toastNear({ where: "buttons", first: addButton.current, last: buyButton.current });
    }
    // COMPRAR AGORA não soma de novo: deixa a maior entre o carrinho e a escolha (lote 111).
    const added = (origin === BUY_NOW_LIST ? ensure : add)(line, qty);
    // What went in the cart, not what was asked (the stock may cut it).
    if (added > 0) {
      trackAddToCart(singleItem(item, added), origin);
    }
    return added > 0 || lines.some((l) => lineKey(l) === lineKey(line));
  };

  // COMPRAR AGORA: põe sem somar ao que já estava (fica a maior quantidade) e abre o checkout.
  // Só segue se, durante a conferência, a pessoa não tocou em outra coisa nem saiu da página.
  // O botão segue com o sinal do toque até o checkout abrir.
  const buyNow = async (tap: Tap) => {
    if (going.current) {
      return;
    }
    const mine = ++turn.current;
    const { ok, left } = await checkStock();
    if (ok && mine === turn.current && tapLives(tap) && addMain(BUY_NOW_LIST, left)) {
      going.current = true;
      router.push("/checkout");
    } else {
      endTap(tap);
    }
  };

  // ADICIONAR: só perde a vez para outro toque de compra dado durante a conferência.
  const addNow = async (tap: Tap) => {
    const mine = ++turn.current;
    const { ok, left } = await checkStock();
    if (ok && mine === turn.current && !tap.replaced) {
      addMain(undefined, left);
    }
    endTap(tap);
  };

  // Lote 222: o toque dado antes de a página ficar pronta também passa por aqui. Com um toque
  // por vez (lib/first-tap.ts), repetir o botão durante a conferência não põe a carta de novo.
  const onTap = useFirstTap(
    (tap) => void (tap.kind === "comprar" ? buyNow(tap) : addNow(tap)),
    (kind) => (kind === "comprar" ? buyButton : addButton).current,
  );

  return (
    <Container className="py-9">
      <Breadcrumb
        items={[
          {
            label: gamePixel(item.game, item.gameLabel),
            href: `/singles/${item.game}`,
          },
          { label: pixelText(collection), href: setPath(item.game, item.set) },
          { label: pixelText(card.name), desktopOnly: true },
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
                sizes="(min-width: 1024px) 520px, 185px"
                onFail={() => setBrokenPhoto(item.imageURL)}
              />
              {/* Lote 145: a foto ficou menor no celular; o toque abre ela inteira, como no selado. */}
              {item.imageURL && item.imageURL !== brokenPhoto && (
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

          {/* Lote 190: no slab o h1 ganha a nota, então fica em 48px a partir de sm para o
              ADICIONAR seguir na 1ª tela a 1440x900. Carta solta segue em 54px. */}
          <h1
            className={`font-display mt-4 text-[32px] font-bold leading-none text-white ${item.grade ? "sm:text-[48px]" : "sm:text-[54px]"}`}
          >
            {cardHeading(item)}
          </h1>
          <p className="mt-3 text-base text-muted">
            {meta}
            {japanese && <strong className="text-white"> · {JAPANESE}</strong>}
          </p>
          {showsJapaneseNote(item) && (
            <p className="mt-1 text-sm leading-6 text-muted">{JAPANESE_TOURNAMENT_NOTE}</p>
          )}

          {soldOut ? (
            <SoldOutBox
              name={cardHeading(item)}
              price={item.price}
              path={`/carta/${item.slug}`}
              buttonRef={askButton}
            />
          ) : (
            <div
              className="sticker mt-6 rounded-[14px] bg-surface p-6 max-[379px]:px-4 max-lg:flex max-lg:flex-col"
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
                    ? ` em ${plan.count}x de ${brlTogether(plan.each)} sem juros`
                    : ` em até 6x${SEM_JUROS} no cartão`}
                </p>
              )}
              {/* Lote 164: a linha do frete grátis colada no preço, antes do botão também no
                  celular (a caixa Entrega desce para depois dele). Some só sem mínimo, em qualquer preço.
                  Escura aqui: o botão de compra da carta é rosa, e a linha rosa parecia mais um botão. */}
              {freeShipping && <FreeShippingLine text={freeShipping} tone="escuro" />}
              <div className="max-lg:order-1 max-lg:mt-2">
                <FreeShippingNote minBRL={freeShippingMinBRL} />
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
                  data-compra="adicionar"
                  suppressHydrationWarning
                  onClick={() => onTap("adicionar")}
                  className="arcade-press sticker order-3 min-w-[220px] flex-1 rounded-[10px] bg-brand px-6 py-3.5 font-pixel text-[11px] text-white [--sh:6px] sm:order-2"
                >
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
                  ref={buyButton}
                  type="button"
                  data-compra="comprar"
                  suppressHydrationWarning
                  onClick={() => onTap("comprar")}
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
            {card.name} ({card.number}) é uma carta original de {item.gameLabel} da coleção{" "}
            {collectionNamed(item.game, item.set)},{japanese ? " em japonês," : ""}
            {item.grade ? (
              // Lote 190 (G609): o slab fala de slab. A versão sai sem o "JP" (o "em japonês"
              // já diz) e sem o "cert" (o certificado está na etiqueta da foto).
              <>
                {slabVersion ? ` versão ${slabVersion},` : ""} graduada {item.grade} pela {graderOf(item.grade)} e
                lacrada no slab. O número do certificado está na etiqueta da foto.
              </>
            ) : (
              <>
                {item.variant ? ` versão ${item.variant},` : ""} em condição {item.condition}, conferida uma a uma antes
                do envio.
              </>
            )}{" "}
            Pague por Pix ou cartão em até 6x{SEM_JUROS}, receba em todo o Brasil ou retire na loja em Goiânia.
            {soldOut ? " No momento está esgotada: pergunte no WhatsApp se vai chegar de novo." : ""}
          </p>
        </div>
      </div>
      {barOpen &&
        (soldOut ? (
          <BuyBar title={`${card.name} ${card.number}`} price="Esgotado">
            <a
              href={restockURL(cardHeading(item), `/carta/${item.slug}`)}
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
        <ArtViewer src={fullPhoto(item.imageURL)} alt={cardHeading(item)} onClose={() => setPhotoOpen(false)} />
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
