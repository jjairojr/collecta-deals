"use client";

import { useEffect, useRef, useState } from "react";
import { getImageProps } from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import ChristmasClosedNote from "@/components/chrome/ChristmasClosedNote";
import Container from "@/components/ui/Container";
import Breadcrumb from "@/components/ui/Breadcrumb";
import ArtPlaceholder, { isItemPhoto } from "@/components/ui/ArtPlaceholder";
import ArtViewer from "@/components/ui/ArtViewer";
import Stepper from "@/components/ui/Stepper";
import BuyBar, { BUY_BAR_BUTTON } from "@/components/product/BuyBar";
import { BAR_BUY_NOW_LIST, BUY_NOW_BUTTON, BUY_NOW_LIST, isBuyNow } from "@/components/product/BuyNow";
import SoldOutBox from "@/components/product/SoldOutBox";
import ReturnLine from "@/components/product/ReturnLine";
import type { SoldOutNext } from "@/lib/sold-out-next";
import type { PackOrBoxLink } from "@/lib/sealed-guide";
import { SEALED_NOTICE_ID } from "@/lib/sealed-notice";
import FreeShippingNote from "@/components/product/FreeShippingNote";
import FreeShippingLine from "@/components/product/FreeShippingLine";
import { boosterBannerHeadline, pageBoosterOffer, productFreeShippingLine } from "@/lib/free-shipping";
import { sealedItem, trackAddToCart, trackViewItem, trackWhatsAppContact } from "@/lib/analytics";
import { useCart } from "@/lib/cart";
import { lineCap, lineKey } from "@/lib/cart-add";
import { kitName, kitStock, kitToCartLine, sealedToCartLine, unitsTotal } from "@/lib/cart-lines";
import { brl, pixelText } from "@/lib/format";
import { gamePixel } from "@/lib/games";
import { CARD_PRICED_INSTALLMENTS, MAX_INSTALLMENTS, SEM_JUROS, cardPlan } from "@/lib/payment";
import { preorderBar, promisedDate, shipsByPromise, shipsFromLabel } from "@/lib/preorder";
import { kitFromSearch, kitLinkPick, photoStockLabel, stockLine } from "@/lib/stock";
import { useOutOfView } from "@/lib/use-out-of-view";
import { restockURL } from "@/lib/whatsapp";
import type { AccessoryDetail, KitOffer, SealedDetail } from "@/lib/types";
import { sealedCartName } from "@/lib/sealed-names";

// Até 1023px a ordem da compra é outra: nome, preço, quantidade e botão cabem na
// primeira tela, e o resto vem depois (classes max-lg). No computador nada muda.
// A primeira tela que vale é a do iPhone com a barra do Safari à vista: 390x699.
/** A partir destas letras o nome desce de 28px para 24px no celular, para caber em menos linhas. */
const LONG_NAME = 45;

/** O add_to_cart que veio da barra do celular (GA4 item_list_name, Meta content_category). */
const BAR_LIST = "barra_selado";

export default function SealedDetailView({
  item,
  freeShippingMinBRL = 0,
  boosterQty = 0,
  notice,
  barTitle,
  setLabel,
  rating,
  christmasClosed = false,
  christmasMail = false,
  soldOutNext,
  otherPack,
}: {
  item: SealedDetail | AccessoryDetail;
  freeShippingMinBRL?: number;
  /** Quantos deste booster dão frete grátis (freeShippingQty); 0 quando a página não é a do booster. */
  boosterQty?: number;
  /** O aviso do produto (SealedNotice), logo acima de comprar. */
  notice?: React.ReactNode;
  /** O que a barra do celular diz no lugar do nome (barTitleOf). */
  barTitle?: string;
  /** G890: o set oficial da coleção (setLabelOf), no fim da linha de baixo do título. */
  setLabel?: string;
  /** Lote 257: a linha de estrelas embaixo do título, só com avaliação real do produto.
   *  Fica junto do título também no celular (sem order), longe da caixa de compra. */
  rating?: React.ReactNode;
  /** G835: se o aviso da retirada no Natal aparece, pela conta do servidor. */
  christmasClosed?: boolean;
  /** G869: se o aviso do correio até 24/12 aparece, pela conta do servidor. */
  christmasMail?: boolean;
  /** Lote 247: no esgotado, o botão de compra antes do WhatsApp (sealedNext, accessoryNext). */
  soldOutNext?: SoldOutNext;
  /** G1198: no pacote, a caixa da coleção; na caixa, o pacote (packOrBoxLink). */
  otherPack?: PackOrBoxLink;
}) {
  const { add, ensure, lines } = useCart();
  const router = useRouter();
  const going = useRef(false);
  const [qty, setQty] = useState(1);
  const [kitSKU, setKitSKU] = useState<string | null>(null);
  const [photoOpen, setPhotoOpen] = useState(false);

  const sealed = item.kind === "sealed";
  const path = `/${sealed ? "selado" : "acessorio"}/${item.slug}`;
  // G1345: a barra do celular diz o nome curto das ETB e do booster 30 JP; o H1 fica inteiro.
  const barName = (sealed && sealedCartName(item.slug, item.name)) || item.name;
  // O botão da página: comprar, ou o PERGUNTAR do esgotado. Fora da tela, a barra assume.
  const pageButton = useRef<HTMLButtonElement & HTMLAnchorElement>(null);
  const barOpen = useOutOfView(pageButton, `${item.slug}:${item.soldOut}`) && sealed;
  const wasPrice =
    item.kind === "sealed" && item.wasPrice !== undefined && item.wasPrice > item.price ? item.wasPrice : undefined;
  const promoLabel = item.kind === "sealed" ? item.promo : undefined;
  const preorder = item.badge === "PRE-VENDA";
  const promise = shipsByPromise(item);
  const kits = item.soldOut ? [] : (item.kits ?? []);
  const kit = kits.find((k) => k.sku === kitSKU);
  // G1129: no selado com kits, a barra fixa leva ao checkout (COMPRAR AGORA) e observa o
  // COMPRAR AGORA da página. Sem kits, pré-venda e esgotado seguem com a barra de antes.
  const barBuyNow = kits.length > 0 && !preorder;
  const price = kit ? kit.price : item.price;
  const cardPrice = kit ? kit.cardPrice : item.cardPrice;
  const bestKit = kits.reduce<KitOffer | undefined>(
    (best, k) => (!best || k.price / k.units < best.price / best.units ? k : best),
    undefined,
  );
  const bestSaving = bestKit ? savingPct(item.price, bestKit.units, bestKit.price) : 0;
  const bestSKU = bestSaving > 0 ? bestKit?.sku : undefined;
  const maxQty = kit ? kitStock(item.stockLeft, kit.units) : item.stockLeft;
  const offer = item.soldOut || preorder
    ? ({ kind: "none" } as const)
    : pageBoosterOffer(boosterQty, kit ? kit.units : null, lineCap(maxQty), qty);
  const installments = cardPrice !== undefined ? CARD_PRICED_INSTALLMENTS : MAX_INSTALLMENTS;
  // G1196: o total das unidades avulsas, a mesma conta da linha do carrinho.
  const units = kit ? null : unitsTotal(item, item.stockLeft, qty);
  // Lote 164: a linha do frete grátis, em qualquer preço (sem teto desde o #226).
  const freeShipping = productFreeShippingLine(freeShippingMinBRL);
  const plan = cardPrice !== undefined ? cardPlan(cardPrice) : null;
  const soldPct =
    item.stockTotal > 0
      ? Math.round(((item.stockTotal - item.stockLeft) / item.stockTotal) * 100)
      : 0;

  const subtitle = [...new Set([item.set, item.meta, setLabel].filter(Boolean))].join(
    " · ",
  );

  useEffect(() => {
    trackViewItem(sealedItem(item));
  }, [item]);

  // A link can open the page with a kit already picked (an ad for the kit of 10:
  // ?kit=10). Read once per product, so it never undoes what the buyer picks; a
  // kit that does not fit the stock leaves the single unit. G834: a kit the store
  // does not offer now (hidden by the Christmas price) opens N units instead.
  useEffect(() => {
    const picked = kitLinkPick(kitFromSearch(window.location.search), item);
    if (picked && "kitSKU" in picked) {
      setKitSKU(picked.kitSKU);
      setQty(1);
    } else if (picked) {
      setQty(picked.qty);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.slug]);

  const pick = (sku: string | null) => {
    setKitSKU(sku);
    setQty(1);
  };

  // The event carries what went in the cart, not what was asked: nothing at the
  // stock cap, and only the part that fit when the stock cuts the rest.
  // `origin` says it came from the phone bar; the page button sends none, as always.
  // Devolve se o produto está no carrinho depois do toque (entrou agora ou já estava no limite).
  const addToCart = (origin?: string): boolean => {
    // COMPRAR AGORA não soma de novo: deixa a maior entre o carrinho e a escolha (lote 111).
    const put = isBuyNow(origin) ? ensure : add;
    const inCart = (line: { slug: string; sku: string }) => lines.some((l) => lineKey(l) === lineKey(line));
    if (kit) {
      const line = kitToCartLine(item, kit, item.stockLeft);
      const added = put(line, qty);
      if (added > 0) {
        trackAddToCart(
          {
            ...sealedItem(item, added),
            item_name: kitName(item.name, kit.units),
            price: kit.price / 100,
          },
          origin,
        );
      }
      return added > 0 || inCart(line);
    }
    const line = sealedToCartLine(item, item.stockLeft);
    const added = put(line, qty);
    if (added > 0) {
      trackAddToCart(sealedItem(item, added), origin);
    }
    return added > 0 || inCart(line);
  };

  // COMPRAR AGORA: põe no carrinho sem apagar o resto e sem somar ao que já estava
  // (fica a maior quantidade) e abre o checkout, que conta o InitiateCheckout.
  // G1131: a barra passa a lista dela; o botão da página segue com comprar_agora.
  const buyNow = (list: string = BUY_NOW_LIST) => {
    if (going.current) {
      return;
    }
    if (addToCart(list)) {
      going.current = true;
      router.push("/checkout");
    }
  };

  return (
    <Container className="pb-9 pt-3 lg:pt-9">
      {/* G549 (lote 171): no celular a trilha some e a foto fica mais baixa, para o
          COMPRAR AGORA caber inteiro na primeira tela do Instagram (390 x 744). O menu
          de cima já leva ao jogo; no computador a trilha e a foto não mudam. */}
      <Breadcrumb
        className="max-lg:hidden"
        items={
          sealed
            ? [
                {
                  label: gamePixel(item.game, item.gameLabel),
                  href: `/singles/${item.game}`,
                },
                { label: "SELADOS", href: `/selado/${item.game}` },
                { label: pixelText(item.name), desktopOnly: true },
              ]
            : [
                { label: "ACESSORIOS", href: "/acessorios" },
                { label: pixelText(item.name), desktopOnly: true },
              ]
        }
      />

      <div className="grid gap-3 lg:mt-6 lg:grid-cols-2 lg:gap-10">
        {/* Left — gallery */}
        <div className="min-w-0">
          <div
            className="sticker sticker-5 rounded-[18px] bg-brand-soft p-2 lg:p-[26px]"
            style={{ ["--sh" as string]: "8px" }}
          >
            <div className="relative h-[clamp(112px,15svh,200px)] overflow-hidden rounded-[8px] border-4 border-outline max-lg:bg-white lg:aspect-[5/7] lg:h-auto">
              <ArtPlaceholder
                hue="royal"
                angle="45"
                label={sealed ? "FOTO DA CAIXA\nLACRE VISIVEL" : "FOTO DO PRODUTO"}
                imageURL={item.imageURL}
                alt={item.name}
                priority
                fit="contain-mobile"
              />
              {item.imageURL && (
                <button
                  type="button"
                  onClick={() => setPhotoOpen(true)}
                  aria-label={`Ver a foto inteira de ${item.name}`}
                  className="absolute inset-0 lg:hidden"
                />
              )}
              {(item.soldOut || preorder) && (
                <span
                  className={`pointer-events-none absolute left-2 top-2 px-1.5 py-1 font-pixel text-[8px] lg:hidden ${
                    item.soldOut ? "bg-outline text-brand-soft" : "bg-brand text-white"
                  }`}
                >
                  {item.soldOut ? "ESGOTADO" : "PRE-VENDA"}
                </span>
              )}
              {/* G1199: no celular o estoque fica em cima da foto, na 1ª tela, sem custo de altura.
                  A linha de baixo continua. No computador nada muda. */}
              {sealed && !item.soldOut && !preorder && item.stockLeft > 0 && (
                <span className="pointer-events-none absolute left-2 top-2 border-2 border-brand bg-outline px-1.5 py-1 font-pixel text-[8px] text-brand lg:hidden">
                  {photoStockLabel(item.stockLeft)}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Right — buy */}
        <div className="flex min-w-0 flex-col lg:block">
          <div className="flex flex-wrap gap-2 max-lg:order-1 max-lg:mt-6">
            {/* No celular este selo fica em cima da foto. */}
            {preorder && (
              <span className="bg-brand px-2.5 py-1.5 font-pixel text-[8px] text-white max-lg:hidden">
                PRE-VENDA
              </span>
            )}
            <span className="bg-brand-soft px-2.5 py-1.5 font-pixel text-[8px] text-outline">
              {sealed ? "LACRADO" : "ACESSORIO"}
            </span>
          </div>

          <h1
            className={`font-display font-bold text-white lg:mt-4 lg:text-[50px] lg:leading-none ${
              item.name.length >= LONG_NAME ? "text-[24px] leading-[1.08]" : "text-[28px] leading-[1.05]"
            }`}
          >
            {item.name}
          </h1>
          {rating}
          <p className="mt-3 text-base text-muted max-lg:order-1">{subtitle}</p>

          {item.soldOut ? (
            <SoldOutBox
              name={item.name}
              price={item.price}
              path={path}
              notice={notice}
              compact
              buttonRef={pageButton}
              next={soldOutNext}
            />
          ) : (
            <div
              className="sticker rounded-[14px] max-lg:mt-2 max-lg:flex max-lg:flex-col max-lg:border-0! max-lg:shadow-none! lg:mt-6 lg:bg-surface lg:p-6"
              style={{ ["--sh" as string]: "6px" }}
            >
              {kits.length > 0 && (
                <div className="mb-5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-pixel text-[10px] text-white sm:text-[11px]">
                      LEVE MAIS, PAGUE MENOS
                    </span>
                    {bestSaving > 0 && (
                      <span className="bg-brand px-2 py-1 font-pixel text-[8px] text-white">
                        ATE -{bestSaving}%
                      </span>
                    )}
                  </div>
                  <div role="radiogroup" aria-label="Quantas unidades" className="mt-3 flex flex-col gap-2.5">
                    <KitOption
                      label="1 UNIDADE"
                      units={1}
                      price={item.price}
                      fullPrice={item.price}
                      active={!kit}
                      best={false}
                      onPick={() => pick(null)}
                    />
                    {kits.map((k) => (
                      <KitOption
                        key={k.sku}
                        label={`KIT ${k.units} UNIDADES`}
                        units={k.units}
                        price={k.price}
                        fullPrice={item.price * k.units}
                        active={kit?.sku === k.sku}
                        best={k.sku === bestSKU}
                        onPick={() => pick(k.sku)}
                      />
                    ))}
                  </div>
                </div>
              )}
              {/* G447: no celular o selo e o "de ... por" ficam na mesma linha, acima do preço,
                  na primeira tela. O selo fica 4 px mais baixo e a margem 4 px menor, para o ADICIONAR
                  caber inteiro também a 360. No computador o bloco não muda (selo em cima). */}
              {wasPrice !== undefined && (promoLabel || !kit) && (
                <div className="max-lg:mb-1 max-lg:flex max-lg:flex-wrap max-lg:items-center max-lg:gap-x-3 max-lg:gap-y-1.5">
                  {promoLabel && (
                    <p className="mb-3 inline-block bg-brand px-2.5 py-1.5 font-display text-sm font-bold text-white max-lg:mb-0 max-lg:py-1">
                      {promoLabel}
                    </p>
                  )}
                  {!kit && (
                    <p className="mb-1 text-sm text-muted max-lg:mb-0">
                      de <span className="line-through">{brl(wasPrice)}</span> por
                    </p>
                  )}
                </div>
              )}
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="font-pixel text-[22px] text-brand sm:text-[32px]">{brl(price)}</span>
                {cardPrice !== undefined && (
                  <span className="font-pixel text-[9px] text-brand-soft">NO PIX</span>
                )}
                {kit && kit.price < item.price * kit.units && (
                  <span className="text-base text-faint line-through">{brl(item.price * kit.units)}</span>
                )}
              </div>
              {cardPrice !== undefined && (
                <p className="mt-2 text-sm text-muted">
                  {/* G449: parcela mínima de R$ 5, como na carta avulsa. */}
                  ou <strong className="text-white">{brl(cardPrice)}</strong>
                  {plan
                    ? ` em ${plan.count}x de ${brl(plan.each)} sem juros`
                    : ` em até ${installments}x${SEM_JUROS} no cartão`}
                </p>
              )}
              {/* G1196: com 2 ou mais unidades (o link ?kit=N sem kit à venda põe N aqui), o total
                  aparece antes do clique. A conta é a da linha do carrinho (lineTotal). */}
              {!kit && units && (
                <p className="mt-1 text-sm text-white">
                  {units.qty} unidades: <strong>{brl(units.total)}</strong> no Pix
                </p>
              )}
              {kit && (
                <p className="mt-2 text-sm text-muted">
                  Kit com {kit.units} unidades: sai a{" "}
                  <strong className="text-white">{brl(Math.round(kit.price / kit.units))}</strong> cada
                  {kit.price < item.price * kit.units && (
                    <>
                      {" "}
                      e você economiza{" "}
                      <strong className="text-brand-soft">{brl(item.price * kit.units - kit.price)}</strong>
                    </>
                  )}
                  .
                </p>
              )}
              {/* G520 (lote 162): no booster da regra, a faixa fica colada no preço, na primeira tela.
                  QUERO N só põe N no seletor: a pessoa vê o total antes de pôr no carrinho.
                  Uma linha só, de 52 px em todos os estados: a 390x699 o ADICIONAR da página
                  continua inteiro na tela. A explicação ("na opção mais barata") fica na caixa Entrega. */}
              {offer.kind !== "none" && (
                <div className="mt-2 flex h-[52px] items-center gap-3 rounded-md border-2 border-brand py-0.5 pl-3 pr-0.5">
                  <p className="min-w-0 flex-1 truncate text-[14px] font-semibold text-white">
                    {offer.kind === "kit" ? "Com este kit, o frete é grátis" : boosterBannerHeadline(boosterQty)}
                  </p>
                  {offer.kind === "pick" &&
                    (offer.done ? (
                      <span className="flex h-11 shrink-0 items-center px-2 font-pixel text-[10px] text-brand-soft">
                        ✓ PRONTO
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setQty(boosterQty)}
                        aria-label={`Escolher ${boosterQty} unidades`}
                        className="sticker h-11 shrink-0 rounded-[8px] bg-brand px-3 font-pixel text-[13px] text-white [--sh:3px]"
                      >
                        QUERO {boosterQty}
                      </button>
                    ))}
                </div>
              )}
              {/* Lote 164: a linha do frete grátis fica no lugar da faixa do booster. A faixa só
                  volta se o servidor mandar a regra dos boosters de novo; sem ela (#229), toda
                  página de produto mostra só esta linha, antes do botão também no celular. */}
              {offer.kind === "none" && freeShipping && <FreeShippingLine text={freeShipping} />}
              <div className="max-lg:order-1 max-lg:mt-2">
                <FreeShippingNote
                  minBRL={freeShippingMinBRL}
                  preorder={preorder}
                  boosterQty={boosterQty}
                  christmasClosed={christmasClosed}
                  christmasMail={christmasMail}
                />
              </div>
              {item.shipsFrom && (
                <p className="mt-2 text-sm text-white lg:mt-4 lg:rounded-[8px] lg:border-[3px] lg:border-brand lg:bg-outline lg:px-3 lg:py-2">
                  {promise ? (
                    <>
                      {promise} Pode não chegar antes do Natal.
                    </>
                  ) : promisedDate(item.shipsFrom) ? (
                    <>
                      <strong className="max-lg:text-brand-soft">Pré-venda:</strong> envio e retirada a partir de {shipsFromLabel(item.shipsFrom)}.
                    </>
                  ) : (
                    <>
                      <strong className="max-lg:text-brand-soft">Pré-venda</strong>, data de envio a confirmar.
                    </>
                  )}
                </p>
              )}
              {!preorder && (
                <div className="mt-4 font-pixel text-[9px] text-brand-soft max-lg:order-1">
                  {stockLine(item.name, sealed, item.stockLeft, item.stockTotal, soldPct > 0)}
                </div>
              )}
              {!preorder && soldPct > 0 && (
                <div className="mt-2 h-[18px] overflow-hidden rounded-[10px] border-[3px] border-brand bg-outline max-lg:order-1 max-lg:shrink-0">
                  <div
                    className="h-full"
                    style={{
                      width: `${soldPct}%`,
                      backgroundImage:
                        "repeating-linear-gradient(90deg,#F6559B 0 10px,#FDC4E5 10px 20px)",
                    }}
                  />
                </div>
              )}

              {notice}
              {/* G1328: com letra grande (@max-[17em]; a 320 e 100% o bloco tem mais de 17em), o
                  botão desce para uma linha só dele, na largura toda, e cresce com a letra. A 100% nada muda. */}
              <div className={`mt-3.5 @container ${notice ? "" : "lg:mt-5"}`}>
                <div className="flex items-stretch gap-3 lg:flex-wrap @max-[17em]:flex-wrap">
                  <Stepper value={qty} onChange={setQty} max={lineCap(maxQty)} touch />
                  <button
                    ref={barBuyNow ? undefined : pageButton}
                    type="button"
                    onClick={() => addToCart()}
                    aria-label={preorder ? "Garantir pré-venda" : "Adicionar ao carrinho"}
                    aria-describedby={notice ? SEALED_NOTICE_ID : undefined}
                    className="arcade-press sticker h-[52px] min-w-0 flex-1 rounded-[10px] bg-royal px-2 font-pixel text-[11px] text-white lg:h-auto lg:min-w-[220px] lg:px-6 lg:py-3.5 @max-[17em]:h-auto @max-[17em]:min-h-[52px] @max-[17em]:basis-full @max-[17em]:py-3 @max-[17em]:break-words"
                    style={{ ["--sh" as string]: "6px" }}
                  >
                    {preorder ? "GARANTIR" : "ADICIONAR"}
                    <span className="max-lg:hidden">{preorder ? " PRE-VENDA" : " AO CARRINHO"}</span>
                  </button>
                </div>
              </div>
              <button
                ref={barBuyNow ? pageButton : undefined}
                type="button"
                onClick={() => buyNow()}
                aria-label="Comprar agora e ir para o checkout"
                aria-describedby={notice ? SEALED_NOTICE_ID : undefined}
                className={`mt-3 w-full max-lg:shrink-0 ${BUY_NOW_BUTTON}`}
                style={{ ["--sh" as string]: "6px" }}
              >
                COMPRAR AGORA
              </button>
              {/* G1319: colada no botão, sem max-lg:order-1. Carta e acessório: o texto da carta. */}
              <ReturnLine sealed={sealed} className="mt-2.5" />
              {/* G1198: do pacote à caixa e da caixa ao pacote, logo abaixo do COMPRAR AGORA (16ª volta
                  do Designer): acima dos botões, a 320 ela tiraria o ADICIONAR do booster OP18 da 1ª tela. */}
              {otherPack && (
                <p className="mt-3 text-sm text-muted">
                  {otherPack.lead}{" "}
                  {/* G1344: 44 px de toque sem mexer no desenho. Fica em linha (inline-block quebraria a
                      linha do pacote em outro lugar); a folga vale para cada pedaço de linha. Em cima só 8 px:
                      com 12, ela cobre a ponta do link da devolução logo acima e rouba o toque dele. */}
                  <Link href={otherPack.href} className="relative pt-2 pb-[18px] text-white underline underline-offset-2">
                    {otherPack.name}, <strong>{brl(otherPack.price)}</strong> no Pix ›
                  </Link>
                </p>
              )}
            </div>
          )}

          {/* Specs */}
          <div className="mt-6 grid grid-cols-1 gap-3.5 max-lg:order-1 sm:grid-cols-2">
            {item.specs.map((s) => (
              <div
                key={s.key}
                className="rounded-[10px] border-[3px] border-royal bg-outline p-4"
              >
                <div className="font-pixel text-[8px] text-brand-soft">
                  {s.key}
                </div>
                <div className="mt-1.5 text-[15px] font-bold text-white">
                  {s.value}
                </div>
              </div>
            ))}
          </div>

          <p className="mt-6 text-[14px] leading-relaxed text-muted max-lg:order-1">
            {sealed ? (
              <>
                {item.name} é um produto selado de {item.gameLabel}
                {item.language ? ` em ${item.language.toLowerCase()}` : ""}, com
                lacre original de fábrica conferido antes do envio. Pague por
                Pix ou cartão em até {installments}x{SEM_JUROS} no checkout do site e receba em todo o
                Brasil, ou retire na loja em Goiânia.
              </>
            ) : (
              <>
                {item.name} é um acessório para TCG, novo e conferido antes do
                envio — serve para qualquer jogo da loja. Pague por Pix ou cartão
                em até {installments}x{SEM_JUROS} no checkout do site e receba em todo o Brasil, ou
                retire na loja em Goiânia.
              </>
            )}
            <ChristmasClosedNote className="mt-2 font-bold text-white" />
          </p>
        </div>
      </div>
      {barOpen &&
        (item.soldOut ? (
          <BuyBar title={barName} price="Esgotado">
            <a
              href={restockURL(item.name, path)}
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
            // G950 (L1): até 24/12, no lugar do nome cortado, o prazo do correio. Kit, pré-venda e
            // produto com aviso (barTitle) ficam como antes. Em 25/12 christmasMail vira falso e o nome volta.
            title={
              christmasMail && !preorder && !kit && !barTitle
                ? undefined
                : (barTitle ?? (kit ? `Kit ${kit.units} unidades` : preorder ? undefined : barName))
            }
            shipping={preorder ? preorderBar(item) : christmasMail && !kit && !barTitle ? "Correio: após o Natal" : undefined}
            price={brl(price)}
            priceNote={cardPrice !== undefined ? "no Pix" : undefined}
          >
            {barBuyNow ? (
              <button
                type="button"
                onClick={() => buyNow(BAR_BUY_NOW_LIST)}
                aria-label="Comprar agora e ir para o checkout"
                aria-describedby={notice ? SEALED_NOTICE_ID : undefined}
                className={`${BUY_BAR_BUTTON} max-[359.98px]:px-3 max-[359.98px]:text-[9px]`}
              >
                COMPRAR AGORA
              </button>
            ) : (
              <button
                type="button"
                onClick={() => addToCart(BAR_LIST)}
                aria-label={preorder ? "Garantir pré-venda" : "Adicionar ao carrinho"}
                aria-describedby={notice ? SEALED_NOTICE_ID : undefined}
                className={BUY_BAR_BUTTON}
              >
                {preorder ? "GARANTIR" : "ADICIONAR"}
              </button>
            )}
          </BuyBar>
        ))}
      {photoOpen && item.imageURL && (
        <ArtViewer src={fullPhoto(item.imageURL)} alt={item.name} onClose={() => setPhotoOpen(false)} />
      )}
    </Container>
  );
}

// A foto original da loja pesa; inteira na tela do celular, 1080px bastam.
function fullPhoto(url: string): string {
  return isItemPhoto(url) ? getImageProps({ src: url, alt: "", width: 1080, height: 1512 }).props.src : url;
}

function savingPct(unitPrice: number, units: number, kitPrice: number): number {
  const full = unitPrice * units;
  if (full <= 0) {
    return 0;
  }
  return Math.round(((full - kitPrice) / full) * 100);
}

function KitOption({
  label,
  units,
  price,
  fullPrice,
  active,
  best,
  onPick,
}: {
  label: string;
  units: number;
  price: number;
  fullPrice: number;
  active: boolean;
  best: boolean;
  onPick: () => void;
}) {
  const saving = savingPct(fullPrice, 1, price);
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onPick}
      className={`flex w-full items-center gap-3 rounded-[10px] border-[3px] px-3 py-3 text-left transition-colors sm:px-4 ${
        active
          ? "border-brand bg-brand/15"
          : "border-outline bg-outline hover:border-royal-light"
      }`}
    >
      <span
        aria-hidden
        className={`flex h-5 w-5 shrink-0 items-center justify-center border-[3px] ${
          active ? "border-brand" : "border-faint"
        }`}
      >
        {active && <span className="h-2 w-2 bg-brand" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-pixel text-[9px] text-white sm:text-[10px]">{label}</span>
          {saving > 0 && (
            <span className="bg-brand-soft px-1.5 py-0.5 font-pixel text-[8px] text-outline">
              -{saving}%
            </span>
          )}
          {best && (
            <span className="bg-brand px-1.5 py-0.5 font-pixel text-[8px] text-white">
              MELHOR PRECO
            </span>
          )}
        </span>
        <span className="mt-1.5 block text-sm text-muted">
          {units > 1 ? (
            <>
              <strong className="text-white">{brl(Math.round(price / units))}</strong> cada
            </>
          ) : (
            "preço avulso"
          )}
        </span>
      </span>
      <span className="shrink-0 text-right">
        <span className="block text-lg font-bold tabular-nums text-white">{brl(price)}</span>
        {saving > 0 && (
          <span className="block text-xs tabular-nums text-faint line-through">{brl(fullPrice)}</span>
        )}
      </span>
    </button>
  );
}
