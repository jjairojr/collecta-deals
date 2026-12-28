"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Trash2 } from "lucide-react";
import Container from "@/components/ui/Container";
import ArtPlaceholder from "@/components/ui/ArtPlaceholder";
import Stepper from "@/components/ui/Stepper";
import SoldOutLines from "@/components/cart/SoldOutLines";
import CartWaiting from "@/components/cart/CartWaiting";
import {
  accountParam,
  cartLineItem,
  trackAddToCart,
  trackBeginCheckout,
  trackGenerateLead,
  trackRemoveFromCart,
  trackViewCart,
} from "@/lib/analytics";
import { useAccount } from "@/lib/account";
import { useCart } from "@/lib/cart";
import { lineCap, lineKey } from "@/lib/cart-add";
import { lineTotal } from "@/lib/cart-lines";
import { keepShoppingHref, lineHref, lineTitle } from "@/lib/cart-links";
import { cartCapNote } from "@/lib/stock";
import { LINK_EXPIRED } from "@/lib/inapp";
import { paidText } from "@/lib/paid-cart";
import { useStockCheck } from "@/lib/cart-stock";
import { ENVELOPE_NOTE, showsEnvelopeNote } from "@/lib/cards-envelope";
import {
  boosterMissingNote,
  boosterMoreNote,
  cartBarFreeShipping,
  cartBoosterState,
  cartLineBoosterNote,
  cartFreeShipping,
  FREE_OPTION,
  freeShippingRange,
  freeShippingRule,
  type BoosterDeal,
} from "@/lib/free-shipping";
import { watchSummaryPhrase, type SummarySource } from "@/lib/barra-frete-resumo";
import { brl } from "@/lib/format";
import { useBarraFixaMedida } from "@/lib/use-barra-fixa";
import { installmentsFor, unitPriceFor, SEM_JUROS } from "@/lib/payment";
import { cartNote, preorderLine } from "@/lib/preorder";
import type { CartLine } from "@/lib/types";
import type { BoosterKitOffer } from "@/lib/offers";
import CartKitOffer from "@/components/cart/CartKitOffer";
import CompleteWith from "@/components/cart/CompleteWith";
import { BarViewEvent } from "@/components/cart/FreeShippingNudge";
import { cartCompleteWith, nudgeBar, type SuggestCard } from "@/lib/free-shipping-nudge";
import TrustBlock from "@/components/cart/TrustBlock";
import CofreBox from "@/components/cart/CofreBox";
import { buildOrder, whatsappURL } from "@/lib/whatsapp";
import { christmasShippingLine } from "@/lib/christmas";
import { useBeforeChristmas } from "@/components/chrome/ChristmasClosedNote";
import { AD_PROMO_CODE, AD_PROMO_TEXT, adPromoOn } from "@/lib/ad-promo";
import StoreHoursInline from "@/components/chrome/StoreHoursInline";

// Quanto tempo o "Item tirado · DESFAZER" fica no lugar da linha.
const UNDO_MS = 6000;

/** A linha tirada fica no mesmo lugar, com a mesma altura, enquanto dá para desfazer. */
interface Taken {
  key: string;
  line: CartLine;
  height: number;
  undo: () => void;
}

// Quanto a chegada do app espera a resposta. O servidor espera a loja por até 8 s e aí usa a cópia:
// passou disto, não vem mais, e uma resposta atrasada não troca o carrinho que já está na tela.
const ARRIVAL_MS = 12_000;

const HANDOFF_EXPIRED = "O link do app expirou. Volte ao app e toque em Pagar no site de novo.";

/** G1440: a linha do cupom do anúncio, pela hora do navegador (some sozinha no fim do cupom). */
function useAdPromo(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    setOn(adPromoOn());
  }, []);
  return on;
}

function handoffNotice(count: number, missing: number, fromLink = false): string {
  const where = fromLink ? "" : " do app";
  const loaded =
    count === 0
      ? `Nenhum item${where} está disponível.`
      : `Carrinho${where} carregado: ${count} ${count === 1 ? "item" : "itens"}.`;
  if (missing === 0) {
    return loaded;
  }
  return `${loaded} ${missing} ${missing === 1 ? "item esgotou" : "itens esgotaram"} e ficou de fora.`;
}

export default function CartView({
  kitOffer,
  freeShippingMinBRL = 0,
  boosterDeal = null,
  suggestions = [],
  gameBySku = {},
  openSets = [],
}: {
  kitOffer?: BoosterKitOffer;
  freeShippingMinBRL?: number;
  boosterDeal?: BoosterDeal | null;
  suggestions?: SuggestCard[];
  gameBySku?: Record<string, string>;
  /** G1158: as coleções que abrem, para o "Continuar comprando ›" (cart-links.ts). */
  openSets?: string[];
} = {}) {
  const { lines, soldOut, total, setQty, remove, clear, add, paid, dismissPaid } = useCart();
  const { refresh, status: accountStatus } = useAccount();
  const router = useRouter();
  const params = useSearchParams();
  const origin = params.get("origem");
  const fromLink = origin === "link";
  const fromApp = origin === "app" || fromLink;
  const handoffFailed = params.get("erro") === "1";
  const [notice, setNotice] = useState<string | null>(null);
  const beforeXmas = useBeforeChristmas();
  const adPromo = useAdPromo();
  const [importing, setImporting] = useState(fromApp && !handoffFailed);
  useStockCheck({ onCut: setNotice });
  const [taken, setTaken] = useState<Taken[]>([]);
  const rowEls = useRef(new Map<string, HTMLDivElement>());
  // A ordem da tela guarda o lugar da linha tirada: a de baixo não sobe para baixo do dedo.
  const order = useRef<string[]>([]);
  const rows = useMemo(() => {
    const live = new Map(lines.map((l) => [lineKey(l), l]));
    const gone = new Map(taken.filter((t) => !live.has(t.key)).map((t) => [t.key, t]));
    const keep = order.current.filter((k) => live.has(k) || gone.has(k));
    order.current = [...keep, ...[...live.keys()].filter((k) => !keep.includes(k))];
    return order.current.map((k) => ({ key: k, line: live.get(k), taken: gone.get(k) }));
  }, [lines, taken]);
  // Com o carrinho do app a caminho, nem os esgotados do carrinho velho aparecem: vale a tela de
  // espera, mais abaixo.
  const undoing = importing || rows.some((r) => r.taken);
  const viewed = useRef(false);
  const imported = useRef(false);

  useEffect(() => {
    if (!fromApp || imported.current) {
      return;
    }
    imported.current = true;
    if (handoffFailed) {
      setNotice(HANDOFF_EXPIRED);
      router.replace("/carrinho");
      return;
    }
    const giveUp = new AbortController();
    const late = window.setTimeout(() => giveUp.abort(), ARRIVAL_MS);
    fetch("/api/carrinho/app/linhas", { cache: "no-store", signal: giveUp.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`linhas ${res.status}`))))
      .then((data: { lines: CartLine[]; missing: number }) => {
        // Pelo link, sem nada para trazer, o carrinho deste navegador fica como está.
        if (fromLink && data.lines.length === 0 && data.missing === 0) {
          setNotice(LINK_EXPIRED);
          return;
        }
        clear();
        for (const line of data.lines) {
          const { qty, ...rest } = line;
          add(rest, qty);
        }
        setNotice(handoffNotice(data.lines.length, data.missing, fromLink));
      })
      .catch(() => setNotice(fromLink ? LINK_EXPIRED : HANDOFF_EXPIRED))
      .finally(() => {
        window.clearTimeout(late);
        setImporting(false);
        void refresh();
        router.replace("/carrinho");
      });
  }, [fromApp, fromLink, handoffFailed, clear, add, refresh, router]);

  useEffect(() => {
    if (!viewed.current && lines.length > 0) {
      viewed.current = true;
      trackViewCart(lines);
    }
  }, [lines]);

  // G788: a linha do frete na barra fixa some enquanto a frase do Resumo está na tela acima da
  // barra. Depois de cada render, só volta a olhar se a frase, a linha ou a barra trocaram de
  // elemento. QA G788: useLayoutEffect mede antes da pintura, então quem abre com o Resumo à
  // vista já vê a linha escondida no 1º quadro; a rolagem acerta antes do quadro (flushSync).
  // QA G788 (5ec40a6): ao voltar pelo app, a rolagem devolvida é medida no rAF dos primeiros
  // quadros e também acerta antes da pintura (flushSync).
  const [summaryInView, setSummaryInView] = useState(false);
  const summaryShown = useRef(false);
  const payBar = useRef<HTMLDivElement>(null);
  useBarraFixaMedida(payBar);
  const watched = useRef<{ phrase: Element | null; line: Element | null; bar: Element | null; stop: () => void } | null>(
    null,
  );
  useLayoutEffect(() => {
    const phrase = document.querySelector("[data-frete-resumo]");
    const line = document.querySelector<HTMLElement>("[data-linha-frete-barra]");
    const bar = line?.closest<HTMLElement>(".barra-fixa") ?? null;
    const w = watched.current;
    if (w && w.phrase === phrase && w.line === line && w.bar === bar) {
      return;
    }
    w?.stop();
    const show = (inView: boolean, source: SummarySource) => {
      if (inView === summaryShown.current) {
        return;
      }
      summaryShown.current = inView;
      if (source === "rolagem" || source === "quadro") {
        flushSync(() => setSummaryInView(inView));
      } else {
        setSummaryInView(inView);
      }
    };
    watched.current = { phrase, line, bar, stop: watchSummaryPhrase(phrase, bar, line, show) };
  });
  useEffect(
    () => () => {
      watched.current?.stop();
      watched.current = null;
    },
    [],
  );

  // Lote 213: o aviso do pedido pago some quando a pessoa sai do carrinho.
  useEffect(() => dismissPaid, [dismissPaid]);

  const paidBox = paid && (
    <div
      role="status"
      className="sticker mb-6 rounded-[12px] bg-royal px-5 py-4 text-[15px] leading-snug text-white"
      style={{ ["--sh" as string]: "4px" }}
    >
      <p>{paidText(paid, paid.rest && lines.length + soldOut.length > 0)}</p>
      {paid.link && Date.now() < paid.link.until && (
        <Link
          href={`/pedido/${paid.link.id}`}
          className="-mb-3 inline-flex min-h-11 items-center font-bold text-white underline underline-offset-4"
        >
          Ver pedido
        </Link>
      )}
    </div>
  );
  const banner = (
    <>
      {paidBox}
      {notice && (
        <div
          className="sticker mb-6 rounded-[12px] bg-royal px-5 py-4 text-[15px] leading-snug text-white"
          style={{ ["--sh" as string]: "4px" }}
        >
          {notice}
        </div>
      )}
    </>
  );

  if (lines.length === 0 && !undoing && soldOut.length > 0) {
    return (
      <Container narrow className="py-9">
        <h1 className="mb-7 font-display text-4xl font-bold leading-none text-white sm:text-[52px]">Carrinho</h1>
        {banner}
        <div className="max-w-xl">
          <SoldOutLines />
        </div>
      </Container>
    );
  }

  // Quem chega do app não vê o carrinho velho deste navegador, nem "Carrinho vazio", enquanto o de
  // lá não vem: com o FINALIZAR à mão, o pedido saía com os itens errados.
  if (importing) {
    return (
      <Container narrow className="py-16">
        <CartWaiting />
      </Container>
    );
  }

  if (lines.length === 0 && !undoing) {
    return (
      <Container narrow className="py-16">
        {banner}
        <div
          className="sticker sticker-5 mx-auto flex max-w-md flex-col items-center gap-5 rounded-[18px] bg-outline px-8 py-14 text-center"
          style={{ ["--sh" as string]: "8px" }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/mascot.png"
            alt=""
            className="h-24 w-24 rounded-full border-4 border-outline object-cover"
          />
          <h1 className="font-display text-4xl font-bold text-white">
            Carrinho vazio
          </h1>
          <p className="font-pixel text-[10px] leading-relaxed text-brand-soft">
            INSERT COIN - ESCOLHA SUAS CARTAS
          </p>
          <Link
            href="/singles"
            className="arcade-press sticker rounded-[10px] bg-brand px-5 py-3 font-pixel text-[10px] text-white"
            style={{ ["--sh" as string]: "5px" }}
          >
            EXPLORAR SINGLES
          </Link>
        </div>
      </Container>
    );
  }

  const count = lines.reduce((n, l) => n + l.qty, 0);
  const cardTotal = lines.reduce((s, l) => s + unitPriceFor(l, "card") * l.qty, 0);
  const installments = installmentsFor(lines);
  const note = cartNote(lines);
  // G529: a mesma conta da caixa do Resumo, numa linha curta em cima da barra fixa do celular.
  // Só em reais, nunca em boosters (G548), mesmo se a regra dos boosters voltar.
  const barLine = cartBarFreeShipping(
    freeShippingMinBRL,
    total,
    showsEnvelopeNote(lines, Math.round(freeShippingMinBRL * 100) - total),
  );

  // A faixa "Complete com": o que falta no Pix, null com o frete grátis ou sem mínimo. G799: o
  // "Ver cartas" da barra fixa só aparece quando a faixa tem carta (a mesma conta dela).
  const stripMissing = cartFreeShipping(freeShippingMinBRL, total) === "missing" ? Math.round(freeShippingMinBRL * 100) - total : null;
  const stripHasCards = cartCompleteWith(suggestions, lines, gameBySku, stripMissing, total).length > 0;

  // G1447: `conta` sim ou não; com a conta ainda carregando, o campo não vai.
  const startCheckout = () => trackBeginCheckout(lines, total, undefined, accountParam(accountStatus));

  // Lixeira do "−" e botão Tirar: o mesmo caminho, um evento por item tirado. No lugar da
  // linha fica "Item tirado · DESFAZER" por alguns segundos, com a mesma altura.
  const take = (l: CartLine) => {
    const key = lineKey(l);
    const height = rowEls.current.get(key)?.offsetHeight ?? 0;
    trackRemoveFromCart(l);
    const t: Taken = { key, line: l, height, undo: remove(l) };
    setTaken((all) => [...all.filter((x) => x.key !== key), t]);
    setTimeout(() => setTaken((all) => all.filter((x) => x !== t)), UNDO_MS);
  };
  // O item volta ao carrinho: conta como adicionado de novo.
  const undoTake = (t: Taken) => {
    t.undo();
    trackAddToCart(cartLineItem(t.line));
    setTaken((all) => all.filter((x) => x !== t));
  };
  const takenRow = (t: Taken) => (
    <div
      key={t.key}
      role="status"
      className="sticker flex items-center justify-between gap-3 rounded-[14px] bg-outline px-4 py-3"
      style={{ ["--sh" as string]: "5px", minHeight: t.height || undefined }}
    >
      <p className="min-w-0 text-sm text-[#c9c9d1]">
        Item tirado: <strong className="text-white">{lineTitle(t.line)}</strong>
      </p>
      <button
        type="button"
        onClick={() => undoTake(t)}
        aria-label={`Desfazer: pôr ${lineTitle(t.line)} de volta no carrinho`}
        className="sticker inline-flex min-h-11 shrink-0 items-center rounded-[10px] bg-white px-3 font-pixel text-[10px] text-outline [--sh:3px] hover:bg-brand-soft"
      >
        DESFAZER
      </button>
    </div>
  );

  // Tirou o último item: o DESFAZER fica na tela antes do carrinho vazio.
  if (lines.length === 0) {
    return (
      <Container narrow className="py-9">
        <h1 className="mb-7 font-display text-4xl font-bold leading-none text-white sm:text-[52px]">Carrinho</h1>
        {paidBox}
        <div className="max-w-xl space-y-4">
          <SoldOutLines />
          {rows.map((r) => r.taken && takenRow(r.taken))}
        </div>
      </Container>
    );
  }

  const whatsapp = () => {
    trackBeginCheckout(lines, total, undefined, accountParam(accountStatus));
    trackGenerateLead(total);
    window.open(whatsappURL(buildOrder(lines, total)), "_blank", "noopener");
  };

  return (
    <Container narrow className="py-9">
      <h1 className="font-display text-4xl font-bold leading-none text-white sm:text-[52px]">
        Carrinho
      </h1>
      <div className="mt-3 font-pixel text-[9px] text-brand">
        {count} {count === 1 ? "ITEM" : "ITENS"}
      </div>
      {paid || notice ? <div className="mt-6">{banner}</div> : null}

      <div className="mt-7 grid gap-7 lg:grid-cols-[1.4fr_.6fr] lg:items-start">
        {/* Line items */}
        <div className="min-w-0 space-y-4">
          <SoldOutLines />
          {rows.map(({ line: l, taken: t }) => !l ? (t && takenRow(t)) : (
            <div
              key={lineKey(l)}
              ref={(el) => {
                if (el) {
                  rowEls.current.set(lineKey(l), el);
                } else {
                  rowEls.current.delete(lineKey(l));
                }
              }}
              className="sticker grid grid-cols-[64px_1fr] items-center gap-4 rounded-[14px] bg-surface p-4 sm:grid-cols-[78px_1fr_auto_auto] sm:gap-[18px] @container"
              style={{ ["--sh" as string]: "5px" }}
            >
              {/* G1158: foto e nome levam de volta à página do item. A foto fica fora do Tab e do
                  leitor de tela: o nome é o mesmo link, logo ao lado. */}
              <Link
                href={lineHref(l)}
                tabIndex={-1}
                aria-hidden="true"
                className="relative block aspect-[5/7] w-16 overflow-hidden rounded-[6px] border-[3px] border-outline sm:w-[78px] @max-[12em]:col-span-2"
              >
                <ArtPlaceholder
                  hue={l.kind === "single" ? "brand" : "royal"}
                  angle="90"
                  label=""
                  imageURL={l.imageURL}
                  alt={lineTitle(l)}
                />
              </Link>

              {/* G1355: com letra grande (linha com menos de 12em) a foto sobe e o nome sai inteiro,
                  nas 2 colunas. Com letra 100% a linha passa de 12em e nada muda. */}
              <div className="min-w-0 @max-[12em]:col-span-2">
                <Link
                  href={lineHref(l)}
                  className="font-display line-clamp-3 break-words text-lg font-bold leading-tight text-white underline-offset-4 hover:text-brand-soft hover:underline sm:line-clamp-2 sm:text-[21px] @max-[12em]:line-clamp-none"
                >
                  {lineTitle(l)}
                </Link>
                {/* G1356: com letra grande, o meta e o vendedor quebram em vez de cortar com "…". */}
                <div className="truncate text-xs text-muted @max-[12em]:whitespace-normal @max-[12em]:break-words">{l.meta}</div>
                {l.shipsFrom && (
                  <div className="mt-1 text-xs font-bold text-brand">
                    {preorderLine({ ...l, shipsFrom: l.shipsFrom })}
                  </div>
                )}
                <div className="mt-1 truncate font-pixel text-[8px] text-brand-soft @max-[12em]:whitespace-normal @max-[12em]:break-words">
                  {l.seller.toUpperCase()}
                </div>
              </div>

              <div className="col-span-2 flex flex-wrap items-center gap-x-3 gap-y-2 sm:col-span-1 sm:flex-col sm:items-end">
                <Stepper
                  value={l.qty}
                  onChange={(n) => setQty(l, n)}
                  max={lineCap(l.stock)}
                  size="sm"
                  onRemove={() => take(l)}
                  removeLabel={`Tirar ${lineTitle(l)} do carrinho`}
                  capNote={cartCapNote(l.stock)}
                />
                {/* G1074: no teto, a linha diz por quê; no limite da linha, "Até 99 por item.". */}
                {l.qty >= lineCap(l.stock) && (
                  <p aria-hidden="true" className="order-last basis-full text-xs leading-4 text-muted sm:order-none sm:basis-auto sm:whitespace-nowrap sm:text-right">
                    {cartCapNote(l.stock)}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => take(l)}
                  aria-label={`Tirar ${lineTitle(l)} do carrinho`}
                  className="sticker inline-flex min-h-11 items-center gap-1.5 rounded-[10px] bg-white px-3 text-sm font-bold text-outline [--sh:3px] hover:bg-brand-soft sm:order-last"
                >
                  <Trash2 size={16} strokeWidth={2.6} aria-hidden />
                  Tirar
                </button>
                {/* G1054: "no Pix", ou "Pix ou cartão" como no Resumo, e a conta por unidade com 2 ou mais. */}
                <div className="ml-auto text-right sm:ml-0">
                  <div className="font-pixel text-[13px] text-brand">{brl(lineTotal(l))}</div>
                  <div className="mt-1 whitespace-nowrap text-xs text-muted">
                    {unitPriceFor(l, "card") !== l.price ? "no Pix" : "Pix ou cartão"}
                    {l.qty > 1 ? ` · ${l.qty} × ${brl(l.price)}` : ""}
                  </div>
                </div>
              </div>
              <BoosterLineNote
                note={cartLineBoosterNote(boosterDeal, lines, l, lineCap(l.stock), freeShippingMinBRL, total)}
                onMore={(to) => setQty(l, to)}
                name={lineTitle(l)}
              />
            </div>
          ))}

          <CartKitOffer offer={kitOffer} />

          <div
            className="sticker flex items-center gap-4 rounded-[14px] bg-royal px-5 py-4"
            style={{ ["--sh" as string]: "5px" }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/mascot.png"
              alt=""
              className="h-11 w-11 shrink-0 rounded-full border-2 border-outline object-cover"
            />
            <p className="text-[15px] leading-snug text-white">
              Pague com{" "}
              <strong className="font-bold text-brand-soft">
                Pix ou cartão
              </strong>{" "}
              pelo Mercado Pago. Enviamos para todo o Brasil com rastreio.
            </p>
          </div>
        </div>

        {/* Summary */}
        <div
          className="sticker sticker-5 min-w-0 rounded-[16px] bg-outline p-5 sm:p-[26px] lg:row-span-2"
          style={{ ["--sh" as string]: "8px" }}
        >
          <div className="font-pixel text-[11px] text-brand-soft">RESUMO</div>

          {/* Sem CEP no carrinho: o frete é cotado só na etapa 1 do checkout, que começa pelo CEP. */}
          <FreeShippingProgress minBRL={freeShippingMinBRL} pixCents={total} lines={lines} boosterDeal={boosterDeal} keepShopping={keepShoppingHref(lines, gameBySku, openSets)} />
          {/* Lote 256: o evento da barra e a faixa "Complete com", logo abaixo dela. */}
          <BarViewEvent place="cart" bar={nudgeBar(freeShippingMinBRL, total, showsEnvelopeNote(lines, Math.round(freeShippingMinBRL * 100) - total))} />
          <CompleteWith missingCents={stripMissing} cartPixCents={total} cards={suggestions} gameBySku={gameBySku} />
          {/* Lote 258 B2: com o cofre ligado e o carrinho cabendo nele, a caixa do cofre. */}
          <CofreBox lines={lines} />

          <dl className="mt-5 space-y-3 text-[15px]">
            <Row label="Subtotal" value={brl(total)} />
          </dl>
          <p className="mt-3 text-sm text-[#c9c9d1]">
            <strong className="text-white">Frete:</strong> você vê o preço e o prazo na primeira etapa, pelo CEP.{" "}
            <Link href="/frete"
              // G1334: 44 px de toque sem mudar a linha, como o "Voltar ao carrinho" do checkout.
              // relative: sem ele, a linha de baixo do parágrafo fica por cima da folga e o toque cai a 33 px.
              className="relative -my-[13px] inline-block py-[13px] text-brand-soft underline underline-offset-4"
            >
              Frete e prazos
            </Link>
            . Em Goiânia, retire na loja sem frete: <StoreHoursInline />.
          </p>
          {/* G911 (CEO, frase já aprovada): até a véspera do Natal, pela data de Brasília no navegador, como a caixa Entrega do produto. */}
          {beforeXmas && <p className="mt-2 text-sm font-bold text-white">{christmasShippingLine()}</p>}

          <div className="my-5 border-t-[3px] border-brand" />

          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <span className="font-pixel text-[10px] text-white">TOTAL</span>
            <span className="font-pixel text-[18px] text-brand sm:text-[22px]">
              {brl(total)}
            </span>
          </div>
          <p className="mt-2 text-xs text-muted">
            {cardTotal !== total
              ? `sem o frete · no Pix · ${brl(cardTotal)} no cartão em até ${installments}x${SEM_JUROS}`
              : `sem o frete · Pix ou cartão em até ${installments}x${SEM_JUROS}`}
          </p>
          <p className="mt-1 text-xs font-bold text-white">
            Retirando na loja em Goiânia, o total é este: sem frete.
          </p>
          {/* G1440 (CEO): o cupom do anúncio, até o fim de 04/01/2027 em São Paulo (lib/ad-promo.ts), pela hora do navegador. */}
          {adPromo && (
            <p className="mt-2 text-xs text-white">
              Cupom <span className="font-bold text-brand-soft">{AD_PROMO_CODE}</span>: {AD_PROMO_TEXT}
            </p>
          )}

          {note && (
            <p className="mt-3 rounded-[8px] border-[3px] border-brand px-3 py-2 text-xs text-white">{note}</p>
          )}

          {/* No celular este botão é o da barra fixa, no fim da página. */}
          <Link
            href="/checkout"
            onClick={startCheckout}
            className="mt-5 hidden w-full rounded-[10px] border-4 border-white bg-brand px-6 py-3.5 text-center font-pixel text-[11px] text-white transition-transform hover:-translate-y-0.5 lg:block"
            style={{ boxShadow: "0 0 0 4px #0b0b0c" }}
          >
            FINALIZAR COMPRA
          </Link>
          <button
            type="button"
            onClick={whatsapp}
            className="mt-4 block min-h-11 w-full rounded px-2 py-2 text-center text-xs text-muted underline-offset-4 hover:text-brand-soft hover:underline"
          >
            ou feche o pedido pelo WhatsApp
          </button>
          {/* G1029: em letra normal e uma linha só a 320 e a 360 (cerca de 213 px em 230). */}
          <p className="mt-3 text-center text-xs text-muted">Pagamento seguro pelo Mercado Pago</p>
          <a
            href="#confianca"
            className="mt-2 block rounded px-2 py-2 text-center text-xs text-muted underline-offset-4 hover:text-brand-soft hover:underline lg:hidden"
          >
            Com dúvida? Veja a loja e os vídeos ↓
          </a>
        </div>

        {/* Below the pay button on the phone; under the items on the desktop. */}
        <TrustBlock origin="carrinho" className="lg:col-start-1 lg:row-start-2" />
      </div>

      {/* Celular: o total e o próximo passo sempre à vista, como no checkout. A classe
          barra-fixa (globals.css) abre o espaço no fim da página; a linha do frete (G529), com a
          classe barra-fixa-alta, abre mais. */}
      {/* G1288: com letra grande (@max-[17em], barra @container) fica em dois andares, como a do
          checkout: o total em cima e FINALIZAR na largura toda. A 100% nunca liga. */}
      <div ref={payBar} className="barra-fixa fixed inset-x-0 bottom-0 z-40 border-t-4 border-brand bg-outline px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 lg:hidden @container">
        {/* G529: o empurrão para o mínimo sem rolar. A caixa do Resumo segue com o detalhe e o
            aviso para leitor de tela; esta linha não repete o anúncio. G788: com a frase do Resumo
            na tela, a linha só ganha hidden. Fica no DOM com a barra-fixa-alta, então o espaço no
            fim da página não muda durante a rolagem. */}
        {barLine && (
          <p data-linha-frete-barra className="barra-fixa-alta mb-2 text-[12px] font-bold leading-[18px] text-white" hidden={summaryInView}>
            {barLine.kind === "free" ? (
              <span className="text-brand">✓ Frete grátis liberado</span>
            ) : (
              <>
                Faltam <span className="text-brand">{barLine.amount}</span> para o frete grátis
                {stripHasCards && (
                  <>
                    {" · "}
                    {/* G799: leva à faixa "Complete com". O py-3 com -my-3 dá área de toque sem
                        aumentar a linha nem a barra. */}
                    <a href="#complete-com" className="-my-3 inline-block py-3 text-brand underline">
                      Ver cartas ›
                    </a>
                  </>
                )}
              </>
            )}
          </p>
        )}
        <div className="flex items-center gap-3 @max-[17em]:flex-wrap">
          <div className="min-w-0 flex-1 @max-[17em]:order-first @max-[17em]:basis-full">
            <div className="text-xs text-[#c9c9d1] @max-[17em]:whitespace-nowrap">Total sem o frete</div>
            {/* G1061: a 320, total de 5 dígitos em 12px para não encostar no botão. */}
            <div className={`mt-1 whitespace-nowrap font-pixel ${total >= 1_000_000 ? "text-[12px] min-[360px]:text-[13px]" : "text-[13px]"} text-brand`}>{brl(total)}</div>
            {/* G446: quem vai pagar no cartão vê o total dele sem descer até o Resumo.
                G1061: se quebrar, quebra depois de "no Pix ·"; o valor no cartão fica inteiro. */}
            <div className="text-[11px] text-muted">
              {cardTotal !== total ? (
                <>
                  no Pix · <span className="whitespace-nowrap">{brl(cardTotal)} no cartão</span>
                </>
              ) : (
                "no Pix"
              )}
            </div>
          </div>
          <Link
            href="/checkout"
            onClick={startCheckout}
            className="flex min-h-[48px] shrink-0 items-center rounded-[10px] bg-brand px-4 font-pixel text-[10px] text-white @max-[17em]:flex-1 @max-[17em]:justify-center"
          >
            FINALIZAR
          </Link>
        </div>
      </div>
    </Container>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between">
      <dt className="text-[#c9c9d1]">{label}</dt>
      <dd className="text-white">{value}</dd>
    </div>
  );
}

// G520 (lote 162): o aviso dos boosters na própria linha, ao lado do seletor que resolve.
// O botão leva a linha até a quantidade da regra, sem passar do estoque.
function BoosterLineNote({
  note,
  onMore,
  name,
}: {
  note: ReturnType<typeof cartLineBoosterNote>;
  onMore: (to: number) => void;
  name: string;
}) {
  if (!note) {
    return null;
  }
  if (note.kind === "free") {
    return (
      <p className="col-span-2 text-[13px] font-bold text-brand sm:col-span-4">✓ Frete grátis liberado</p>
    );
  }
  return (
    <div className="col-span-2 flex items-center gap-3 sm:col-span-4">
      <p className="min-w-0 flex-1 text-[13px] text-brand">{boosterMoreNote(note.missing)}</p>
      <button
        type="button"
        onClick={() => onMore(note.to)}
        aria-label={`Pôr mais ${note.missing} de ${name} no carrinho`}
        className="sticker h-11 shrink-0 rounded-[10px] bg-brand px-3 font-pixel text-[11px] text-white [--sh:3px]"
      >
        + {note.missing}
      </button>
    </div>
  );
}

function BoosterProgress({ deal, missing, minBRL }: { deal: BoosterDeal; missing: number; minBRL: number }) {
  const pct = Math.round(((deal.qty - missing) / deal.qty) * 100);
  return (
    <div className="mt-4 rounded-[10px] border-2 border-brand bg-surface p-3" aria-live="polite">
      <p data-frete-resumo className="text-[13px] text-white">
        {missing === 0 ? `Frete grátis liberado ${FREE_OPTION}.` : `${boosterMissingNote(missing)}.`}
      </p>
      <div
        className="mt-2 h-2 overflow-hidden rounded-full bg-outline"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-label="Progresso para o frete grátis"
      >
        <div className="h-full bg-brand" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-2 text-[11px] text-muted">
        Com {deal.qty} unidades de {deal.name}, avulsas ou em kit, o frete é grátis {FREE_OPTION}
        {minBRL > 0 ? `. Também vale em compras ${freeShippingRange(minBRL)} em produtos, pelo preço no Pix` : ""}. As
        outras opções de envio continuam pagas.
      </p>
    </div>
  );
}

// The checkout makes the cheapest option free once the
// products reach the minimum at the Pix price, whatever the payment
// (internal/api/orders.go, applyFreeShipping), so the cart counts the Pix total too.
// G1158: o "Continuar comprando ›" das caixas com falta (reais e envelope). O py-3 com -my-3 dá
// área de toque sem aumentar a linha. O min-h-11 garante os 44 px: só o py-3 dava 43-43,5 px,
// porque a linha do texto de 13 px tem menos de 20 px.
function KeepShoppingLink({ href }: { href: string }) {
  return (
    <Link
      data-continuar-comprando
      href={href}
      className="-my-3 inline-block min-h-11 whitespace-nowrap py-3 font-bold text-brand underline"
    >
      Continuar comprando ›
    </Link>
  );
}

// The other rule (lote 157): with the booster of freeShippingSKU in the cart, the box counts
// its units (kits by their units, as the server) instead of the reais, until the deal or
// the reais make the cheapest option free.
function FreeShippingProgress({
  minBRL,
  pixCents,
  lines,
  boosterDeal,
  keepShopping,
}: {
  minBRL: number;
  pixCents: number;
  lines: CartLine[];
  boosterDeal: BoosterDeal | null;
  keepShopping: string;
}) {
  const state = cartFreeShipping(minBRL, pixCents);
  const booster = cartBoosterState(boosterDeal, lines);
  if (boosterDeal && booster.state !== "none" && state !== "free") {
    return <BoosterProgress deal={boosterDeal} missing={booster.state === "missing" ? booster.missing : 0} minBRL={minBRL} />;
  }
  if (state === "off") {
    return null;
  }
  const minCents = Math.round(minBRL * 100);
  const pct = Math.min(100, Math.round((pixCents / minCents) * 100));
  const missing = brl(minCents - pixCents);
  if (state === "missing" && showsEnvelopeNote(lines, minCents - pixCents)) {
    return (
      <div className="mt-4 rounded-[10px] border-2 border-brand bg-surface p-3" aria-live="polite">
        <p className="text-[13px] text-white">{ENVELOPE_NOTE}</p>
        <p className="mt-2 text-[11px] text-muted">
          {freeShippingRule(minBRL)}
        </p>
        <p className="mt-2 text-[13px]">
          <KeepShoppingLink href={keepShopping} />
        </p>
      </div>
    );
  }
  return (
    <div className="mt-4 rounded-[10px] border-2 border-brand bg-surface p-3" aria-live="polite">
      <p data-frete-resumo className="text-[13px] text-white">
        {state === "free" ? `Frete grátis liberado ${FREE_OPTION}.` : `Faltam ${missing} para o frete grátis.`}
        {/* G1158: o caminho de volta à coleção, junto do que falta. */}
        {state === "missing" && (
          <>
            {" "}
            <KeepShoppingLink href={keepShopping} />
          </>
        )}
      </p>
      <div
        className="mt-2 h-2 overflow-hidden rounded-full bg-outline"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-label="Progresso para o frete grátis"
      >
        <div className="h-full bg-brand" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-2 text-[11px] text-muted">
        {freeShippingRule(minBRL)} As outras opções de envio continuam pagas.
      </p>
    </div>
  );
}

