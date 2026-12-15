"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Container from "@/components/ui/Container";
import Breadcrumb from "@/components/ui/Breadcrumb";
import ArtPlaceholder from "@/components/ui/ArtPlaceholder";
import ArtViewer from "@/components/ui/ArtViewer";
import { fullPhoto } from "@/components/ui/fullPhoto";
import Stepper from "@/components/ui/Stepper";
import BuyBar, { BUY_BAR_BUTTON } from "@/components/product/BuyBar";
import { BUY_NOW_BUTTON, BUY_NOW_LIST } from "@/components/product/BuyNow";
import SoldOutBox from "@/components/product/SoldOutBox";
import { SEALED_NOTICE_ID } from "@/lib/sealed-notice";
import FreeShippingNote from "@/components/product/FreeShippingNote";
import FreeShippingLine from "@/components/product/FreeShippingLine";
import { boosterBannerHeadline, pageBoosterOffer, productFreeShippingLine } from "@/lib/free-shipping";
import { sealedItem, trackAddToCart, trackViewItem, trackWhatsAppContact } from "@/lib/analytics";
import { useCart } from "@/lib/cart";
import { lineCap, lineKey } from "@/lib/cart-add";
import { kitLabel, kitStock, kitToCartLine, sealedToCartLine } from "@/lib/cart-lines";
import { brl, pixelText } from "@/lib/format";
import { HUB_PATHS } from "@/lib/game-hubs";
import { gamePixel } from "@/lib/games";
import { CARD_PRICED_INSTALLMENTS, MAX_INSTALLMENTS, SEM_JUROS, cardPlan } from "@/lib/payment";
import { preorderBar, promisedDate, shipsByPromise, shipsFromLabel } from "@/lib/preorder";
import { kitFromSearch, packStockLine, stockLine } from "@/lib/stock";
import { packStock, type SiteLink } from "@/lib/site-pages";
import { endTap, type Tap } from "@/lib/first-tap";
import { useFirstTap } from "@/lib/use-first-tap";
import { useOutOfView } from "@/lib/use-out-of-view";
import { restockURL } from "@/lib/whatsapp";
import type { AccessoryDetail, KitOffer, SealedDetail } from "@/lib/types";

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
  title,
  links,
  pack,
  boxLine,
  packs,
}: {
  item: SealedDetail | AccessoryDetail;
  freeShippingMinBRL?: number;
  /** Quantos deste booster dão frete grátis (freeShippingQty); 0 quando a página não é a do booster. */
  boosterQty?: number;
  /** O aviso do produto (SealedNotice), logo acima de comprar. */
  notice?: React.ReactNode;
  /** O que a barra do celular diz no lugar do nome (barTitleOf). */
  barTitle?: string;
  /** Lote 168b: o nome da página do site (SITE_PAGES), no H1 e na trilha. O carrinho fica com o do catálogo. */
  title?: string;
  /** Lote 168b: os links da página do site, depois do texto. */
  links?: SiteLink[];
  /**
   * Lote 168b: a página é um kit do site (SITE_PACKS): N unidades deste produto. Preço N
   * vezes o dele no Pix e no cartão, estoque o dele (com menos de N, esgotado) e N
   * unidades dele no carrinho. Sem kits do painel e sem a promoção do produto.
   */
  pack?: { units: number; slug: string };
  /** G613: o que vem e o idioma, embaixo do nome ("36 pacotes de booster · Português"; boxLineOf). */
  boxLine?: string;
  /** G615: quantos pacotes a caixa tem, para a conta do preço por pacote (boxLineOf). */
  packs?: number;
}) {
  const { add, ensure, toastNear, lines } = useCart();
  const router = useRouter();
  const going = useRef(false);
  const [qty, setQty] = useState(1);
  const [kitSKU, setKitSKU] = useState<string | null>(null);
  const [photoOpen, setPhotoOpen] = useState(false);
  // Lote 233 (G734): a foto que não carregou. Sem foto na tela, não há o que abrir.
  const [brokenPhoto, setBrokenPhoto] = useState<string>();

  const sealed = item.kind === "sealed";
  const name = title ?? item.name;
  const units = pack?.units ?? 1;
  const soldOut = item.soldOut || (pack !== undefined && packStock(pack, item.stockLeft) === 0);
  const path = `/${sealed ? "selado" : "acessorio"}/${pack?.slug ?? item.slug}`;
  // O botão da página: comprar, ou o PERGUNTAR do esgotado. Fora da tela, a barra assume.
  const pageButton = useRef<HTMLButtonElement & HTMLAnchorElement>(null);
  const priceTag = useRef<HTMLSpanElement>(null);
  const buyButton = useRef<HTMLButtonElement>(null);
  const barOpen = useOutOfView(pageButton, `${path}:${soldOut}`) && sealed;
  const wasPrice =
    !pack && item.kind === "sealed" && item.wasPrice !== undefined && item.wasPrice > item.price ? item.wasPrice : undefined;
  const promoLabel = !pack && item.kind === "sealed" ? item.promo : undefined;
  const preorder = item.badge === "PRE-VENDA";
  const promise = shipsByPromise(item);
  const kits = soldOut || pack ? [] : (item.kits ?? []);
  const kit = kits.find((k) => k.sku === kitSKU);
  const price = kit ? kit.price : item.price * units;
  const cardPrice = kit ? kit.cardPrice : item.cardPrice === undefined ? undefined : item.cardPrice * units;
  const bestKit = kits.reduce<KitOffer | undefined>(
    (best, k) => (!best || k.price / k.units < best.price / best.units ? k : best),
    undefined,
  );
  const bestSaving = bestKit ? savingPct(item.price, bestKit.units, bestKit.price) : 0;
  const bestSKU = bestSaving > 0 ? bestKit?.sku : undefined;
  const maxQty = kit ? kitStock(item.stockLeft, kit.units) : pack ? packStock(pack, item.stockLeft) : item.stockLeft;
  // O contador do kit também respeita o teto da linha do carrinho, que é em boosters: com ele,
  // nenhuma escolha passa de MAX_LINE_QTY e quebra um kit. O estoque mostrado segue inteiro.
  const maxPick = pack && !kit ? packStock(pack, lineCap(item.stockLeft)) : lineCap(maxQty);
  const offer = soldOut || preorder || pack
    ? ({ kind: "none" } as const)
    : pageBoosterOffer(boosterQty, kit ? kit.units : null, lineCap(maxQty), qty);
  const installments = cardPrice !== undefined ? CARD_PRICED_INSTALLMENTS : MAX_INSTALLMENTS;
  // Lote 164: a linha do frete grátis, em qualquer preço (sem teto desde o #226).
  const freeShipping = productFreeShippingLine(freeShippingMinBRL);
  // G613: caixa e combo (mais de 1 pacote) e o esgotado mostram o que vem colado no nome também
  // no celular; pacote avulso, só embaixo do COMPRAR AGORA (Proposta 2 do #273).
  const boxLineFirst = (packs ?? 0) > 1 || soldOut;
  // G615: a conta do preço por pacote, só com o preço da caixa (sem kit escolhido) e com
  // estoque. Não muda o preço: é o preço no Pix dividido pelos pacotes.
  const perPack =
    packs !== undefined && packs > 1 && !kit && !item.soldOut ? (
      <>
        sai <strong className="text-white">{brl(Math.round(item.price / packs))}</strong> cada pacote
        {cardPrice !== undefined ? " no Pix" : ""}
      </>
    ) : null;
  const plan = cardPrice !== undefined ? cardPlan(cardPrice) : null;
  // No kit, o total vendido é em unidades do produto: nem a barra nem o "DE" entram (G686).
  const soldPct =
    !pack && item.stockTotal > 0
      ? Math.round(((item.stockTotal - item.stockLeft) / item.stockTotal) * 100)
      : 0;

  const subtitle = [...new Set([item.set, item.meta].filter(Boolean))].join(
    " · ",
  );

  useEffect(() => {
    trackViewItem(sealedItem(item));
  }, [item]);

  // A link can open the page with a kit already picked (an ad for the kit of 10:
  // ?kit=10). Read once per product, so it never undoes what the buyer picks; a
  // kit that does not exist or does not fit the stock leaves the single unit.
  useEffect(() => {
    const wanted = kitFromSearch(window.location.search);
    const asked = wanted > 0 && !item.soldOut && !pack ? item.kits?.find((k) => k.units === wanted) : undefined;
    if (asked && kitStock(item.stockLeft, asked.units) > 0) {
      setKitSKU(asked.sku);
      setQty(1);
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
    // Dos botões da página, o aviso vai para o alto; da barra fixa, fica em cima dela (G703).
    if (origin !== BAR_LIST) {
      toastNear({ where: "top", first: priceTag.current, button: pageButton.current, last: buyButton.current });
    }
    // COMPRAR AGORA não soma de novo: deixa a maior entre o carrinho e a escolha (lote 111).
    // No kit do site, ADICIONAR só põe kits inteiros: o que sobra do limite fica de fora.
    const put = origin === BUY_NOW_LIST ? ensure : (line: Parameters<typeof add>[0], n: number) => add(line, n, units);
    const inCart = (line: { slug: string; sku: string }) => lines.some((l) => lineKey(l) === lineKey(line));
    if (kit) {
      const line = kitToCartLine(item, kit, item.stockLeft);
      const added = put(line, qty);
      if (added > 0) {
        trackAddToCart(
          {
            ...sealedItem(item, added),
            item_name: `${item.name} · ${kitLabel(kit.units)}`,
            price: kit.price / 100,
          },
          origin,
        );
      }
      return added > 0 || inCart(line);
    }
    // No kit do site, cada kit da escolha são N unidades do produto (6 boosters no Kit 6).
    const line = sealedToCartLine(item, item.stockLeft);
    const added = put(line, qty * units);
    if (added > 0) {
      trackAddToCart(sealedItem(item, added), origin);
    }
    return added > 0 || inCart(line);
  };

  // COMPRAR AGORA: põe no carrinho sem apagar o resto e sem somar ao que já estava
  // (fica a maior quantidade) e abre o checkout, que conta o InitiateCheckout.
  // O botão segue com o sinal do toque até o checkout abrir.
  const buyNow = (tap: Tap) => {
    if (going.current) {
      return;
    }
    if (addToCart(BUY_NOW_LIST)) {
      going.current = true;
      router.push("/checkout");
    } else {
      endTap(tap);
    }
  };

  // Lote 222: o toque dado antes de a página ficar pronta também passa por aqui.
  const onTap = useFirstTap(
    (tap) => {
      if (tap.kind === "comprar") {
        buyNow(tap);
      } else {
        addToCart();
        endTap(tap);
      }
    },
    (kind) => (kind === "comprar" ? buyButton : pageButton).current,
  );

  return (
    <Container className="pb-9 pt-2 lg:pt-9">
      {/* G549 (lote 171): no celular a trilha some e a foto fica mais baixa, para o
          COMPRAR AGORA caber inteiro na primeira tela do Instagram (390 x 744). O menu
          de cima já leva ao jogo; no computador a trilha e a foto não mudam.
          G662 (lote 204): no Safari do iPhone a tela útil é menor (390 x 699). Os respiros
          da foto, do preço e dos botões encolhem só no celular; nenhum texto sai. */}
      <Breadcrumb
        className="max-lg:hidden"
        items={
          sealed
            ? [
                {
                  label: gamePixel(item.game, item.gameLabel),
                  // G631 (lote 195): o nome do jogo leva à página do jogo.
                  href: HUB_PATHS[item.game] ?? `/singles/${item.game}`,
                },
                { label: "SELADOS", href: `/selado/${item.game}` },
                { label: pixelText(name), desktopOnly: true },
              ]
            : [
                { label: "ACESSORIOS", href: "/acessorios" },
                { label: pixelText(name), desktopOnly: true },
              ]
        }
      />

      <div className="grid gap-3 lg:mt-6 lg:grid-cols-2 lg:gap-10">
        {/* Left — gallery */}
        <div className="min-w-0">
          <div
            className="sticker sticker-5 rounded-[18px] bg-brand-soft p-1 max-lg:border-[3px]! lg:p-[26px]"
            style={{ ["--sh" as string]: "8px" }}
          >
            <div className="relative h-[clamp(104px,15svh,200px)] overflow-hidden rounded-[8px] border-4 border-outline max-lg:bg-white lg:aspect-[5/7] lg:h-auto">
              <ArtPlaceholder
                hue="royal"
                angle="45"
                label={sealed ? "FOTO DA CAIXA\nLACRE VISIVEL" : "FOTO DO PRODUTO"}
                imageURL={item.imageURL}
                alt={name}
                priority
                fit="contain-mobile"
                onFail={() => setBrokenPhoto(item.imageURL)}
              />
              {item.imageURL && item.imageURL !== brokenPhoto && (
                <button
                  type="button"
                  onClick={() => setPhotoOpen(true)}
                  aria-label={`Ver a foto inteira de ${name}`}
                  className="absolute inset-0 lg:hidden"
                />
              )}
              {(soldOut || preorder) && (
                <span
                  className={`pointer-events-none absolute left-2 top-2 px-1.5 py-1 font-pixel text-[8px] lg:hidden ${
                    soldOut ? "bg-outline text-brand-soft" : "bg-brand text-white"
                  }`}
                >
                  {soldOut ? "ESGOTADO" : "PRE-VENDA"}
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
              name.length >= LONG_NAME ? "text-[24px] leading-[1.08]" : "text-[28px] leading-[1.05]"
            }`}
          >
            {name}
          </h1>
          {/* G613 (lote 191): o que vem e o idioma, colado no nome. Sem o resumo no guia, sem
              linha. Proposta 2 do #273: no celular fica aqui só em caixa e combo (explica o preço)
              e no esgotado (sem botão para empurrar); em pacote avulso desce para baixo do
              COMPRAR AGORA. No computador fica sempre aqui. */}
          {boxLine && (
            <p className={`mt-1 truncate text-[14px] leading-5 font-semibold text-white ${boxLineFirst ? "" : "max-lg:hidden"}`}>
              {boxLine}
            </p>
          )}
          {/* G615: no computador, embaixo do nome; no celular, embaixo do COMPRAR AGORA. */}
          {perPack && <p className="text-[14px] leading-5 text-muted max-lg:hidden">{perPack}</p>}
          <p className="mt-3 text-base text-muted max-lg:order-1">{subtitle}</p>

          {soldOut ? (
            <SoldOutBox
              name={name}
              price={item.price * units}
              path={path}
              notice={notice}
              compact
              buttonRef={pageButton}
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
                  na primeira tela. O selo fica 4 px mais baixo, para o ADICIONAR caber inteiro também
                  a 360. Os 8 px até o preço (G662) separam os dois rosas, porque a linha do preço
                  ficou justa. No computador o bloco não muda (selo em cima). */}
              {wasPrice !== undefined && (promoLabel || !kit) && (
                <div className="max-lg:mb-2 max-lg:flex max-lg:flex-wrap max-lg:items-center max-lg:gap-x-3 max-lg:gap-y-1.5">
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
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 max-lg:leading-none">
                <span className="font-pixel text-[22px] text-brand sm:text-[32px]" ref={priceTag}>{brl(price)}</span>
                {cardPrice !== undefined && (
                  <span className="font-pixel text-[9px] text-brand-soft">NO PIX</span>
                )}
                {kit && kit.price < item.price * kit.units && (
                  <span className="text-base text-faint line-through">{brl(item.price * kit.units)}</span>
                )}
              </div>
              {cardPrice !== undefined && (
                <p className="mt-2 text-sm text-muted max-lg:mt-1">
                  {/* G449: parcela mínima de R$ 5, como na carta avulsa. */}
                  ou <strong className="text-white">{brl(cardPrice)}</strong>
                  {plan
                    ? ` em ${plan.count}x de ${brl(plan.each)} sem juros`
                    : ` em até ${installments}x${SEM_JUROS} no cartão`}
                </p>
              )}
              {pack && (
                <p className="mt-2 text-sm text-muted">
                  {pack.units} x <strong className="text-white">{brl(item.price)}</strong>
                  {cardPrice !== undefined ? " no Pix" : ""}, o preço do{" "}
                  <Link href={`/selado/${item.slug}`} className="text-brand-soft underline underline-offset-4">
                    {item.kind === "sealed" ? "booster avulso" : "produto avulso"}
                  </Link>
                  .
                </p>
              )}
              {kit && (
                <p className="mt-2 text-sm text-muted max-lg:mt-1">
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
                  {pack ? packStockLine(maxQty) : stockLine(item.name, sealed, item.stockLeft, item.stockTotal, soldPct > 0)}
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
              <div className={`mt-2.5 flex items-stretch gap-3 lg:flex-wrap ${notice ? "lg:mt-3.5" : "lg:mt-5"}`}>
                <Stepper value={qty} onChange={setQty} max={maxPick} touch />
                <button
                  ref={pageButton}
                  type="button"
                  data-compra="adicionar"
                  suppressHydrationWarning
                  onClick={() => onTap("adicionar")}
                  aria-label={preorder ? "Garantir pré-venda" : "Adicionar ao carrinho"}
                  aria-describedby={notice ? SEALED_NOTICE_ID : undefined}
                  className="arcade-press sticker h-[52px] min-w-0 flex-1 rounded-[10px] bg-royal px-2 font-pixel text-[11px] text-white lg:h-auto lg:min-w-[220px] lg:px-6 lg:py-3.5"
                  style={{ ["--sh" as string]: "6px" }}
                >
                  {preorder ? "GARANTIR" : "ADICIONAR"}
                  <span className="max-lg:hidden">{preorder ? " PRE-VENDA" : " AO CARRINHO"}</span>
                </button>
              </div>
              <button
                ref={buyButton}
                type="button"
                data-compra="comprar"
                suppressHydrationWarning
                onClick={() => onTap("comprar")}
                aria-label="Comprar agora e ir para o checkout"
                className={`mt-3 w-full max-lg:shrink-0 ${BUY_NOW_BUTTON}`}
                style={{ ["--sh" as string]: "6px" }}
              >
                COMPRAR AGORA
              </button>
              {/* Proposta 2 do #273, só no celular: as linhas que empurravam o botão para fora da
                  1ª tela ficam logo embaixo dele, antes da caixa Entrega. */}
              {((boxLine && !boxLineFirst) || perPack) && (
                <div className="mt-3 lg:hidden">
                  {boxLine && !boxLineFirst && (
                    <p className="truncate text-[14px] leading-5 font-semibold text-white">{boxLine}</p>
                  )}
                  {perPack && <p className="text-[14px] leading-5 text-muted">{perPack}</p>}
                </div>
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
            {pack ? (
              <>
                {name}: {pack.units} unidades de {item.name}, cada uma com lacre original de fábrica
                conferido antes do envio. O preço do kit é sempre {pack.units} vezes o do avulso, no Pix e no cartão.
                Pague por Pix ou cartão em até {installments}x{SEM_JUROS} no checkout do site e receba em todo o
                Brasil, ou retire na loja em Goiânia.
              </>
            ) : sealed ? (
              <>
                {name} é um produto selado de {item.gameLabel}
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
          </p>
          {links && links.length > 0 && (
            <nav aria-label="Veja também" className="mt-5 max-lg:order-1">
              <p className="font-pixel text-[9px] text-brand-soft">VEJA TAMBEM</p>
              <ul className="mt-2 flex flex-col gap-1 text-[14px]">
                {links.map((l) => (
                  <li key={l.href}>
                    <Link
                      href={l.href}
                      className="inline-block py-1.5 text-white underline underline-offset-4 hover:text-brand-soft"
                    >
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          )}
        </div>
      </div>
      {barOpen &&
        (soldOut ? (
          <BuyBar title={name} price="Esgotado">
            <a
              href={restockURL(name, path)}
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
            title={barTitle ?? (kit ? `Kit ${kit.units} unidades` : preorder ? undefined : name)}
            shipping={preorder ? preorderBar(item) : undefined}
            price={brl(price)}
            priceNote={cardPrice !== undefined ? "no Pix" : undefined}
          >
            <button
              type="button"
              onClick={() => addToCart(BAR_LIST)}
              aria-label={preorder ? "Garantir pré-venda" : "Adicionar ao carrinho"}
              aria-describedby={notice ? SEALED_NOTICE_ID : undefined}
              className={BUY_BAR_BUTTON}
            >
              {preorder ? "GARANTIR" : "ADICIONAR"}
            </button>
          </BuyBar>
        ))}
      {photoOpen && item.imageURL && (
        <ArtViewer src={fullPhoto(item.imageURL)} alt={name} onClose={() => setPhotoOpen(false)} />
      )}
    </Container>
  );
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
