"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import Link from "next/link";
import { Check, ChevronDown, ChevronLeft, ChevronUp } from "lucide-react";
import Container from "@/components/ui/Container";
import CardPaymentPanel from "@/components/checkout/CardPaymentPanel";
import Field from "@/components/checkout/Field";
import InAppCardNotice from "@/components/checkout/InAppCardNotice";
import InAppEarlyNotice from "@/components/checkout/InAppEarlyNotice";
import { orderErrorNotice } from "@/components/checkout/OrderErrorNotice";
import RecentOrderNotice from "@/components/checkout/RecentOrderNotice";
import UFSelect from "@/components/checkout/UFSelect";
import { ChoiceCard, ReviewBlock, StepCard, StepIndicator, type StepNumber } from "@/components/checkout/steps";
import WhatsAppLink from "@/components/chrome/WhatsAppLink";
import ChristmasClosedNote, { useChristmasClosed, useNewYearClosed } from "@/components/chrome/ChristmasClosedNote";
import StoreHoursInline from "@/components/chrome/StoreHoursInline";
import {
  CEP_IDLE,
  cepHandler,
  cepRefused,
  CHECK_CEP,
  isCityCEP,
  manualAddressNote,
  noCarrierNotice,
  shippingChangedNotice,
  USE_STREET_CEP,
  type CEPStatus,
} from "@/lib/checkout-address";
import { addressProblem, buyerProblem, revealFrom, type Problem } from "@/lib/checkout-problems";
import { STEP_BUYER, STEP_DELIVERY, STEP_PAYMENT, STEP_REVIEW } from "@/lib/checkout-steps";
import {
  CHRISTMAS_PICKUP_FIRST_LINE,
  allMissChristmas,
  businessDaysLabel,
  christmasClosedNote,
  christmasNote,
  christmasShippingLine,
  deliveryBy,
  deliveryLabel,
  mayMissChristmas,
  pickupFirstForChristmas,
} from "@/lib/christmas";
import { NEW_YEAR_PICKUP_FIRST_LINE, newYearShippingLine, pickupFirstForNewYear } from "@/lib/new-year";
import { useAccount } from "@/lib/account";
import { useAccountWait } from "@/lib/account-wait";
import {
  accountParam,
  trackAddContactInfo,
  trackAddPaymentInfo,
  trackAddShippingInfo,
  trackApplyCoupon,
  trackBeginCheckout,
  trackCouponError,
  trackGenerateLead,
  trackInAppCardNotice,
  trackCheckoutResume,
  trackCheckoutProblem,
  trackInAppExitArrive,
  trackInAppExitClick,
  trackLoginPrompt,
  trackRemoveCoupon,
  trackShippingQuote,
} from "@/lib/analytics";
import { useCart } from "@/lib/cart";
import {
  forgetResume,
  freshQuote,
  giveUpOutcome,
  latePickupTakes,
  loadResume,
  localOutcome,
  noteAfterCEPChange,
  RESUME_QUOTE_FAILED,
  resumeEnding,
  resumeGuard,
  resumeMode,
  resumeStep,
  resumeWorthIt,
  sameCart,
  saveResume,
  shippingOutcome,
  type CheckoutResume,
  type ResumeEnd,
} from "@/lib/checkout-resume";
import {
  BAR_WAIT_LINES,
  QUOTE_SLOW_TEXT,
  quoteClearsFailed,
  quoteSlowGuard,
  SHIPPING_PENDING_TEXT,
  shipLocked,
  shippingPending,
  shownTotal,
} from "@/lib/quote-wait";
import type { CartLine } from "@/lib/types";
import { capChanges, stockNotice } from "@/lib/cart-add";
import { rememberCartOrder } from "@/lib/cart-order";
import { lineName } from "@/lib/cart-links";
import {
  draftLink,
  markExitArrival,
  redeemDraft,
  rememberOrderExit,
  saveDraft,
  takeDraftCode,
  type CheckoutDraft,
  type ExitApp,
} from "@/lib/checkout-draft";
import { useStockCheck } from "@/lib/cart-stock";
import {
  carriersOf,
  cents,
  cheapestFirst,
  digits,
  hiddenCPF,
  phoneParts,
  isJoin,
  isOutOfStock,
  isPickup,
  isVault,
  lookupCEP,
  maskCEP,
  maskCPF,
  maskPhone,
  measuredTier,
  orderLines,
  replyBody,
  otherRecipient,
  pickupIsCard,
  checkoutBarNote,
  quoteKey,
  quoteShipping as quote,
  quoteSummary,
  rememberedCEP,
  serviceCents,
  serviceLabel,
  stockFromLines,
  validateAddress,
  validateBuyer,
  validCPF,
  type Address,
  type Buyer,
  type CheckoutError,
  type OrderLineInput,
  type ShippingOption,
} from "@/lib/checkout";
import {
  checkPromo,
  couponErrorReason,
  couponReplyReason,
  couponsApplicable,
  NOVIDADES_REFUSAL,
  PROMO_REFUSAL,
  promoChangedNote,
  promoDiscountCents,
  promoItemsCents,
  promoLabel,
  promoLineNote,
  promoSkusIn,
  promoUnitsNote,
  type CheckoutCoupon,
  type PromoCoupon,
} from "@/lib/coupons";
import { AD_PROMO_CODE, adPromoOn } from "@/lib/ad-promo";
import { brl, brlTogether } from "@/lib/format";
import { showsEnvelopeNote } from "@/lib/cards-envelope";
import {
  CARD_COUNTS_PIX,
  cardMissesFreeShipping,
  cartBoosterState,
  checkoutBarUnlockedNote,
  checkoutMissingFreeShipping,
  type BoosterDeal,
  freeShippingMinLabel,
} from "@/lib/free-shipping";
import {
  cofreAte,
  cofreAteTexto,
  cofreCardLine,
  cofreNota,
  cofreView,
} from "@/lib/cofre";
import { fieldScroll, isTextField, keyboardLift } from "@/lib/keyboard-lift";
import type { CardForm } from "@/lib/card-in-site";
import {
  cardGoesOutside,
  cartLink,
  checkoutCartPath,
  DRAFT_LOADED_NOTE,
  exitAttribution,
  exitAttributionFromCookie,
  externalURL,
  inAppBrowser,
  isIOS,
  LINK_EXPIRED,
  linkLoadedNote,
  type InApp,
} from "@/lib/inapp";
import { deviceID, loadDeviceScript } from "@/lib/mercadopago-device";
import { MARKETING_TEXT, MARKETING_TEXT_VERSION } from "@/lib/marketing";
import { INTEREST_FREE, installmentsFor, unitPriceFor, type PaymentMethod, SEM_JUROS } from "@/lib/payment";
import { checkoutNote, payNote, preorderLine } from "@/lib/preorder";
import { unitCount, unitsLabel } from "@/lib/units";
import { paidText } from "@/lib/paid-cart";
import { forgetRecentOrder, rememberRecentOrder, type RecentKind } from "@/lib/recent-order";
import { clearJoinOrder, readJoinOrder } from "@/lib/join-handoff";
import { STORE_ADDRESS_SHORT } from "@/lib/store";
import { useRecentOrder } from "@/lib/use-recent-order";
import { buildOrder, whatsappURL } from "@/lib/whatsapp";
import SoldOutLines from "@/components/cart/SoldOutLines";
import TrustBlock from "@/components/cart/TrustBlock";
import { BarViewEvent, FreeShippingNudgeBar } from "@/components/cart/FreeShippingNudge";
import { nudgeBar } from "@/lib/free-shipping-nudge";
import { watchTopPhrase, type TopSource } from "@/lib/barra-frete-topo";
import { useBarraFixaMedida } from "@/lib/use-barra-fixa";

const EMPTY_BUYER: Buyer = { name: "", email: "", phone: "", cpf: "" };
const EMPTY_ADDRESS: Address = {
  cep: "",
  street: "",
  number: "",
  complement: "",
  district: "",
  city: "",
  state: "",
};

// Folga entre o topo da tela e o campo que falta.
const FIELD_GAP = 24;

// Lote 258 B1: "vault" é o "Guardar no meu cofre" (serviço -3), que só vem na cotação local
// de quem está logado e com o cofre ligado no servidor.
type Mode = "ship" | "pickup" | "join" | "vault";
// Lote 293: o rascunho que espera o carrinho ficar pronto, do app (lote 159) ou da aba.
type PendingRestore = {
  source: "app" | "local";
  draft: CheckoutDraft;
  step: StepNumber;
  reached: StepNumber;
  payment: PaymentMethod;
};
// Aplicado, esperando a cotação nova para decidir o passo.
type Restoring = {
  source: "app" | "local";
  mode: Mode;
  cartChanged: boolean;
  wanted: number;
  cep: string;
  step: StepNumber;
  reached: StepNumber;
  carrierAfter: number;
  localAfter: number;
};
// #397 (Designer, 21/12): o título e a linha de apoio da Entrega seguem a forma de receber.
// No envio, a linha só fica até o CEP ter 8 números.
const DELIVERY_TEXT: Record<Mode, readonly [title: string, line: string]> = {
  ship: ["Para onde vai?", "Digite o CEP. O preço e o prazo aparecem aqui."],
  pickup: ["Retirar na loja", "Você busca na loja em Goiânia-GO. Não precisa de CEP."],
  join: ["Juntar com um pedido pago", "Vai na mesma encomenda do pedido que você já pagou."],
  vault: ["Guardar no meu cofre", "Agora não precisa de CEP. Você informa o endereço quando enviar o cofre."],
};
type BuyerErrors = Partial<Record<keyof Buyer, string>>;
type AddressErrors = Partial<Record<keyof Address, string>>;

interface CreateResponse {
  id: string;
  number?: number;
  initPoint: string;
  // Só vem com a chave MP_CARTAO_NO_SITE ligada e pedido no cartão.
  cardForm?: CardForm | null;
}

async function loadCoupons(): Promise<CheckoutCoupon[]> {
  const res = await fetch("/api/conta/cupons", { cache: "no-store" });
  if (!res.ok) {
    return [];
  }
  const data = (await res.json()) as { coupons?: CheckoutCoupon[] };
  return data.coupons ?? [];
}

const RECENT_TEXT: Record<RecentKind, { title: (number: number) => string; text: string }> = {
  open: {
    title: (n) => `Você abriu o pagamento do pedido #${n}.`,
    text: "Se já pagou, não pague de novo: confira o pedido. Se não pagou, é só seguir por aqui.",
  },
  confirming: {
    title: (n) => `Estamos confirmando o pagamento do pedido #${n}.`,
    text: "O cartão foi enviado e pode ter sido aprovado. Não pague de novo: confira o pedido.",
  },
  paid: {
    title: (n) => `O pedido #${n} já está pago.`,
    text: "Se quiser comprar mais, é só seguir por aqui.",
  },
};

export default function CheckoutView({
  cardInSite = false,
  pixInSite = false,
  fromLink = false,
  exitFrom,
  freeShippingMinBRL = 0,
  boosterDeal = null,
}: {
  /** Lote 167 (G532, G533): the server's free shipping rule, the same the cart shows. */
  freeShippingMinBRL?: number;
  boosterDeal?: BoosterDeal | null;
  /** Lote 159: chegou pelo link da saída do app (`de=`): mede a chegada e troca o código. */
  exitFrom?: ExitApp;
  /** Chegou por /carrinho/levar: o carrinho vem do cookie de passagem (G498). */
  fromLink?: boolean;
  /** O formulário do cartão abre aqui, sem ir à página do Mercado Pago. */
  cardInSite?: boolean;
  /** O QR Code e o copia e cola do Pix aparecem na página do pedido. */
  pixInSite?: boolean;
}) {
  const { lines, soldOut, reprice, cap, clear, add, paid } = useCart();
  const [payment, setPayment] = useState<PaymentMethod>("pix");
  const pixHere = pixInSite && payment === "pix";
  const pixCents = lines.reduce((s, l) => s + unitPriceFor(l, "pix") * l.qty, 0);
  const cardCents = lines.reduce((s, l) => s + unitPriceFor(l, "card") * l.qty, 0);
  const itemsCents = payment === "card" ? cardCents : pixCents;
  const installments = installmentsFor(lines);
  const preorder = checkoutNote(lines);
  const beforePaying = payNote(lines);
  const { status: accountStatus, user } = useAccount();
  // G1447: espera a conta no máximo 1,5 s para o begin_checkout (lib/account-wait.ts).
  const accountReady = useAccountWait(accountStatus);
  const [buyer, setBuyer] = useState<Buyer>(EMPTY_BUYER);
  const [coupons, setCoupons] = useState<CheckoutCoupon[] | null>(null);
  const [selectedCoupons, setSelectedCoupons] = useState<string[]>([]);
  const [couponsVersion, setCouponsVersion] = useState(0);
  const [promo, setPromo] = useState<PromoCoupon | null>(null);
  const [promoInput, setPromoInput] = useState("");
  const [promoError, setPromoError] = useState<string | null>(null);
  const [promoChecking, setPromoChecking] = useState(false);
  // As linhas que o /api/promos/check viu: se o carrinho mudar, o cupom de novidades é conferido de novo.
  const [promoLinesKey, setPromoLinesKey] = useState("");
  const linesKey = lines
    .map((l) => l.sku)
    .sort()
    .join("\n");
  const [address, setAddress] = useState<Address>(EMPTY_ADDRESS);
  // Fora do endereço: trocar o CEP limpa o endereço, e quem recebe continua o mesmo.
  const [recipientInput, setRecipientInput] = useState("");
  const [buyerErrors, setBuyerErrors] = useState<BuyerErrors>({});
  const [addressErrors, setAddressErrors] = useState<AddressErrors>({});
  const [cepStatus, setCepStatus] = useState<CEPStatus>(CEP_IDLE);
  const [mode, setMode] = useState<Mode>("ship");
  const [local, setLocal] = useState<ShippingOption[]>([]);
  const [carriers, setCarriers] = useState<ShippingOption[] | null>(null);
  const [quoting, setQuoting] = useState(false);
  // G966: a cotação por CEP passou dos 5 s. A linha troca para "O frete está demorando." e o
  // CONTINUAR solta; a resposta que chegar depois ainda vale.
  const [quoteSlow, setQuoteSlow] = useState(false);
  const [quoteError, setQuoteError] = useState(false);
  const [localError, setLocalError] = useState(false);
  const [quoteTries, setQuoteTries] = useState(0);
  const [carrierID, setCarrierID] = useState<number | null>(null);
  // Lote 167 (G534): the last quote of each payment method, for the CEP and cart in `key`. Each
  // payment card shows its own total: the quote follows the method, so the card's shipping can
  // differ from the Pix one (R$ 30,97 x R$ 30,72 on 13/12).
  const [methodQuotes, setMethodQuotes] = useState<
    Partial<Record<PaymentMethod, { key: string; carriers: ShippingOption[] }>>
  >({});
  const prefetching = useRef(new Set<string>());
  const [joinOrder, setJoinOrder] = useState("");
  const [joinError, setJoinError] = useState<string | null>(null);
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [cardPay, setCardPay] = useState<{ id: string; number: number; initPoint: string; form: CardForm } | null>(null);
  const [notice, setNotice] = useState<ReactNode>(null);
  const [step, setStep] = useState<StepNumber>(1);
  const [reached, setReached] = useState<StepNumber>(1);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const begun = useRef(false);

  useStockCheck({ paused: submitting || cardPay !== null, onCut: setNotice });

  // O pedido que este navegador já abriu: na etapa em que a pessoa chega e na Revisão.
  const recent = useRecentOrder({ step, review: step === STEP_REVIEW, paused: submitting || cardPay !== null });
  const recentBox = useRef<HTMLElement>(null);
  const recentSeen = useRef("");
  const nothingToPay = lines.length === 0;
  // Quem volta do Mercado Pago cai no meio da Revisão, ou no rodapé se o carrinho
  // esvaziou: leva ao aviso, uma vez por pedido. A espera é para o iPhone, que repõe a
  // rolagem da página guardada depois de mostrá-la.
  const recentKey = recent ? `${recent.id} ${nothingToPay}` : "";
  useEffect(() => {
    if (!recentKey || recentSeen.current === recentKey) {
      return;
    }
    const t = window.setTimeout(() => {
      const el = recentBox.current;
      if (!el) {
        return;
      }
      recentSeen.current = recentKey;
      const { top, bottom } = el.getBoundingClientRect();
      if (top < 0 || bottom > window.innerHeight) {
        el.scrollIntoView({ block: "center", behavior: "instant" });
      }
    }, 150);
    return () => window.clearTimeout(t);
  }, [recentKey]);
  const recentNotice = recent && (
    <RecentOrderNotice
      ref={recentBox}
      title={RECENT_TEXT[recent.kind].title(recent.number)}
      text={RECENT_TEXT[recent.kind].text}
    >
      {/* Link comum: ao voltar, o Safari devolve esta página como estava, preenchida. */}
      <a
        href={`/pedido/${recent.id}`}
        className="mt-3 flex min-h-11 w-full items-center justify-center rounded-[10px] bg-outline px-3 font-pixel text-[9px] text-white"
      >
        {recent.kind === "paid" ? "VER PEDIDO" : "CONFERIR PEDIDO"}
      </a>
    </RecentOrderNotice>
  );

  useEffect(() => {
    // G1447: espera a conta responder, para o begin_checkout levar `conta` (sim ou não), mas
    // no máximo 1,5 s. Passado o teto, sai sem `conta`.
    if (!begun.current && lines.length > 0 && accountReady) {
      begun.current = true;
      trackBeginCheckout(lines, itemsCents, undefined, accountParam(accountStatus));
    }
  }, [lines, itemsCents, accountStatus, accountReady]);

  useEffect(() => {
    loadDeviceScript();
  }, []);

  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted && pixInSite) {
        setSubmitting(false);
      }
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, [pixInSite]);

  // G498: o carrinho que veio pelo link de outro navegador entra aqui, já no passo 1.
  // Igual ao carrinho: troca o carrinho deste navegador pelo do link.
  const [linkNote, setLinkNote] = useState<string | null>(null);
  const [importing, setImporting] = useState(fromLink);
  const imported = useRef(false);
  useEffect(() => {
    if (!fromLink || imported.current) {
      return;
    }
    imported.current = true;
    fetch("/api/carrinho/app/linhas", { cache: "no-store" })
      .then((res) => res.json())
      .then((data: { lines: CartLine[]; missing: number }) => {
        // Sem nada para trazer, o carrinho deste navegador fica como está.
        if (data.lines.length === 0 && data.missing === 0) {
          setLinkNote(LINK_EXPIRED);
          return;
        }
        clear();
        for (const line of data.lines) {
          const { qty, ...rest } = line;
          add(rest, qty);
        }
        setLinkNote(linkLoadedNote(data.lines.length, data.missing));
      })
      .catch(() => setLinkNote(LINK_EXPIRED))
      .finally(() => {
        setImporting(false);
        // G874 (a): o anúncio (utm_*, fbclid) fica na barra para o GA contar a chegada.
        const ad = exitAttribution(new URLSearchParams(window.location.search));
        window.history.replaceState(window.history.state, "", ad ? `/checkout?${ad.slice(1)}` : "/checkout");
      });
  }, [fromLink, clear, add]);

  // Lido depois de montar: o servidor não sabe em que navegador a página abre.
  const [inApp, setInApp] = useState<InApp | null>(null);
  const [ios, setIOS] = useState(false);
  useEffect(() => {
    setInApp(inAppBrowser(navigator.userAgent));
    setIOS(isIOS(navigator.userAgent));
  }, []);
  // Dentro do app, cartão não cria pedido: o pagamento vai para o navegador do
  // celular com o carrinho junto (5 de 5 pedidos no cartão feitos no app
  // venceram sem tentativa no Mercado Pago). O Pix segue aqui.
  const cardOutside = cardGoesOutside(inApp, payment);
  const [outsideTried, setOutsideTried] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const cartRefs = useMemo(() => lines.map((l) => ({ sku: l.sku, qty: l.qty })), [lines]);

  // Com o cartão escolhido no app, a barra de endereço leva o carrinho: é o que o
  // "⋯ › Abrir no navegador externo" do Instagram e do Facebook abre. No passo 1 também
  // (G498), e no passo 3, onde o aviso cedo do cartão manda abrir fora (G874 b).
  const carryCart = cardOutside || step === STEP_DELIVERY || step === STEP_PAYMENT;
  const firstURL = useRef<string | null>(null);
  useEffect(() => {
    if (!inApp) {
      return;
    }
    const here = window.location.pathname + window.location.search;
    firstURL.current ??= here;
    const path = carryCart ? checkoutCartPath(cartRefs, inApp, exitAttributionFromCookie(document.cookie)) : firstURL.current;
    if (here !== path) {
      window.history.replaceState(window.history.state, "", path);
    }
  }, [inApp, carryCart, cartRefs]);

  // Lote 159: com os dados já preenchidos (passou do passo 2), grava o rascunho e
  // leva só o código, depois do "#". Antes disso, ou se a gravação falhar, leva só o
  // carrinho, como no #219.
  const saving = useRef(false);
  const openOutside = () => {
    if (!inApp || saving.current) {
      return;
    }
    trackInAppCardNotice("open_browser", inApp);
    const origin = window.location.origin;
    const ua = navigator.userAgent;
    // G874 (a): o link leva o anúncio de onde a pessoa veio (só utm_* e fbclid).
    const ad = exitAttributionFromCookie(document.cookie);
    const go = (url: string) => {
      window.location.href = externalURL(url, ua);
      // Se o app não deixar sair, a página continua aqui: mostra o caminho pelo ⋯.
      window.setTimeout(() => {
        if (document.visibilityState === "visible") {
          // Lote 289 (G887, D8): rola até a própria linha "Não abriu?", acima da barra (o
          // scroll-margin-bottom dela é a altura da barra), e não até o meio do aviso, que a 320
          // é maior que a tela. O flushSync põe a linha na página antes de rolar.
          flushSync(() => setOutsideTried(true));
          (
            document.getElementById("inapp-card-manual") ??
            document.getElementById("inapp-early-manual") ??
            document.getElementById("inapp-card-notice") ??
            document.getElementById("inapp-early-notice")
          )?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      }, 1500);
    };
    if (reached < STEP_PAYMENT) {
      trackInAppExitClick(inApp, "passo1", "carrinho");
      go(cartLink(origin, cartRefs, inApp, ad));
      return;
    }
    saving.current = true;
    void saveDraft(currentDraft()).then((code) => {
      saving.current = false;
      trackInAppExitClick(inApp, "passo3", code ? "codigo" : "carrinho");
      go(code ? draftLink(origin, cartRefs, inApp, code, ad) : cartLink(origin, cartRefs, inApp, ad));
    });
  };

  const copyCartLink = async () => {
    if (inApp) {
      trackInAppCardNotice("copy_link", inApp);
    }
    try {
      await navigator.clipboard.writeText(
        cartLink(window.location.origin, cartRefs, inApp, exitAttributionFromCookie(document.cookie)),
      );
      setLinkCopied(true);
    } catch {
      setLinkCopied(false);
    }
  };

  // Lote 289 (G886, D7): ao marcar o cartão dentro do app, o aviso nasce embaixo das formas de
  // pagamento, fora da tela a 320. A página rola até ele, com 12 px de folga no alto (scroll-mt-3;
  // o topo do checkout não fica preso), para a pessoa ver por que o botão mudou. Só no toque:
  // o rascunho que chega com o cartão marcado não rola.
  const chooseCard = () => {
    const was = payment;
    flushSync(() => setPayment("card"));
    if (was !== "card" && cardGoesOutside(inApp, "card")) {
      document.getElementById("inapp-card-notice")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const inAppNotice =
    inApp && cardOutside ? (
      <InAppCardNotice
        app={inApp}
        ios={ios}
        tried={outsideTried}
        copied={linkCopied}
        onOpenBrowser={openOutside}
        onCopy={() => void copyCartLink()}
        onChoosePix={() => setPayment("pix")}
      />
    ) : null;

  useEffect(() => {
    document.body.classList.add("no-scanlines");
    return () => document.body.classList.remove("no-scanlines");
  }, []);

  useEffect(() => {
    if (accountStatus !== "ready" || !user) {
      return;
    }
    setBuyer((b) => ({
      ...b,
      name: b.name || user.displayName,
      email: b.email || (user.email ?? ""),
      phone: b.phone || (user.whatsapp ? maskPhone(user.whatsapp) : ""),
    }));
  }, [accountStatus, user]);

  useEffect(() => {
    if (accountStatus !== "ready") {
      setCoupons(null);
      setSelectedCoupons([]);
      setPromo(null);
      return;
    }
    let cancelled = false;
    loadCoupons()
      .then((found) => {
        if (!cancelled) {
          setCoupons(found);
          setSelectedCoupons((prev) => prev.filter((id) => found.some((c) => c.id === id)));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCoupons([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [accountStatus, couponsVersion]);

  // Um só para a vida da tela: ele guarda qual foi o último CEP digitado.
  const [handleCEP] = useState(() =>
    cepHandler(
      lookupCEP,
      (change) => {
        setAddress(change);
      },
      (status) => {
        setCepStatus(status);
        if (status.state === "done") {
          setAddressErrors((e) => {
            const left: AddressErrors = {};
            for (const key of status.missing) {
              left[key] = e[key];
            }
            return { number: e.number, ...left };
          });
        }
      },
    ),
  );

  const cepDigits = digits(address.cep);
  const recipient = otherRecipient(recipientInput, buyer.name);
  const hasCEP = cepDigits.length === 8;
  const joining = mode === "join";
  const quotedCEP = useRef("");
  const payloadLines = useMemo(() => orderLines(lines), [lines]);
  // Lote 293 (G873, G885): cada cotação ganha um número ao começar e o devolve ao terminar. A volta
  // do checkout guardado só decide o passo com a cotação que começou depois dela, nunca com o
  // "cotando" velho de antes (design.md, G885 item 4).
  const localRun = useRef(0);
  const carrierRun = useRef(0);
  // G966: o CEP cuja cotação falhou na volta. A cotação dele que chegar tira o aviso.
  const failedCEP = useRef<string | null>(null);
  const [localDone, setLocalDone] = useState(0);
  const [carrierDone, setCarrierDone] = useState(0);
  // #409 (ACEITE b): o carrinho de agora, para saber se a falta de estoque muda alguma linha.
  const linesNow = useRef(lines);
  linesNow.current = lines;

  useEffect(() => {
    if (payloadLines.length === 0) {
      return;
    }
    let cancelled = false;
    const run = ++localRun.current;
    setLocalError(false);
    quote("", payloadLines, payment)
      .then((services) => {
        if (!cancelled) {
          const found = services.filter((s) => s.serviceID < 0);
          setLocal(found);
          setLocalDone(run);
          if (!found.some((s) => isJoin(s.serviceID))) {
            setMode((m) => (m === "join" ? "ship" : m));
          }
          // O cofre saiu da cotação (carrinho mudou, cofre desligado): volta ao frete, sem marcar nada.
          if (!found.some((s) => isVault(s.serviceID))) {
            setMode((m) => (m === "vault" ? "ship" : m));
          }
        }
      })
      .catch((err: unknown) => {
        if (cancelled) {
          return;
        }
        if (isOutOfStock(err)) {
          // G1443: o mesmo aviso do PAGAR, já na cotação (409 ou 200 com faltas).
          const note = stockNotice(linesNow.current, err.stock);
          if (note) {
            setNotice(note);
          }
          // #409 (ACEITE b): o corte que não muda o carrinho não cota de novo. Esta cotação
          // termina aqui, como falha, senão a volta do checkout espera por ela para sempre.
          const changed = capChanges(linesNow.current, err.stock);
          cap(err.stock);
          if (!changed) {
            setLocalError(true);
            setLocalDone(run);
          }
          return;
        }
        // A retirada que já apareceu continua valendo; a que não carregou ganha "Tentar de novo".
        setLocalError(true);
        setLocalDone(run);
      });
    return () => {
      cancelled = true;
    };
  }, [payloadLines, payment, quoteTries, cap]);

  useEffect(() => {
    // Com a retirada marcada os fretes continuam na lista; só "juntar" dispensa a cotação.
    if (joining || !hasCEP || payloadLines.length === 0) {
      setCarriers(null);
      setCarrierID(null);
      // A cotação cancelada no meio (CEP apagado, "juntar" escolhido) não solta o botão sozinha.
      setQuoting(false);
      setQuoteSlow(false);
      return;
    }
    let cancelled = false;
    const run = ++carrierRun.current;
    setQuoting(true);
    setQuoteError(false);
    setQuoteSlow(false);
    // G966: 5 s de espera, contados do começo desta cotação. TENTAR DE NOVO começa outra.
    const stopSlow = quoteSlowGuard(() => {
      if (!cancelled) {
        setQuoteSlow(true);
      }
    });
    quote(cepDigits, payloadLines, payment)
      .then((services) => {
        if (cancelled) {
          return;
        }
        const found = cheapestFirst(carriersOf(services));
        setCarriers(found);
        setCarrierDone(run);
        // G966 (Designer, nota 1): a cotação do mesmo CEP chegou; o aviso de falha da volta sai.
        if (quoteClearsFailed(failedCEP.current, cepDigits)) {
          failedCEP.current = null;
          setResumeNote((n) => (n?.text === RESUME_QUOTE_FAILED ? null : n));
          setNotice((n) => (n === RESUME_QUOTE_FAILED ? null : n));
        }
        setMethodQuotes((q) => ({ ...q, [payment]: { key: quoteKey(cepDigits, payloadLines), carriers: found } }));
        if (quotedCEP.current !== cepDigits) {
          quotedCEP.current = cepDigits;
          trackShippingQuote("checkout", found.length > 0 ? "ok" : "empty", quoteSummary(found), itemsCents);
        }
        // Keep the customer's pick across re-quotes; never pick for them.
        setCarrierID((prev) => (found.some((s) => s.serviceID === prev) ? prev : null));
      })
      .catch((err: unknown) => {
        if (cancelled) {
          return;
        }
        if (isOutOfStock(err)) {
          // #409 (ACEITE b): o mesmo na cotação por CEP. Sem mudar o carrinho, termina como falha.
          const note = stockNotice(linesNow.current, err.stock);
          if (note) {
            setNotice(note);
          }
          const changed = capChanges(linesNow.current, err.stock);
          cap(err.stock);
          if (!changed) {
            setCarriers([]);
            setQuoteError(true);
            setCarrierDone(run);
          }
          return;
        }
        setCarriers([]);
        setQuoteError(true);
        setCarrierDone(run);
        if (quotedCEP.current !== cepDigits) {
          quotedCEP.current = cepDigits;
          trackShippingQuote("checkout", "error", quoteSummary([]), itemsCents);
        }
      })
      .finally(() => {
        stopSlow();
        if (!cancelled) {
          setQuoting(false);
          setQuoteSlow(false);
        }
      });
    return () => {
      cancelled = true;
      stopSlow();
    };
  }, [joining, hasCEP, cepDigits, payloadLines, payment, quoteTries, cap]);

  // Lote 167 (G534): on the Pagamento step, the other method's quote too, so its card shows what
  // it charges. Once per method, CEP and cart; the browser asks once (the /api/frete route may
  // repeat on a server restart, G565), and a failure only leaves that card with "+ frete" (the
  // main quote above handles errors and stock).
  const otherMethod: PaymentMethod = payment === "pix" ? "card" : "pix";
  const currentQuoteKey = hasCEP ? quoteKey(cepDigits, payloadLines) : "";
  const otherQuoted = methodQuotes[otherMethod]?.key === currentQuoteKey;
  useEffect(() => {
    if (step !== STEP_PAYMENT || mode !== "ship" || !currentQuoteKey || payloadLines.length === 0 || otherQuoted) {
      return;
    }
    const flight = `${otherMethod}|${currentQuoteKey}`;
    if (prefetching.current.has(flight)) {
      return;
    }
    prefetching.current.add(flight);
    quote(cepDigits, payloadLines, otherMethod)
      .then((services) => {
        const found = cheapestFirst(carriersOf(services));
        setMethodQuotes((q) => ({ ...q, [otherMethod]: { key: currentQuoteKey, carriers: found } }));
      })
      .catch(() => {})
      .finally(() => prefetching.current.delete(flight));
  }, [step, mode, currentQuoteKey, cepDigits, payloadLines, otherMethod, otherQuoted]);

  // G906: veio do link de complemento. O número do pedido que vai junto está no
  // sessionStorage, não no endereço; o checkout abre em "juntar" com ele.
  useEffect(() => {
    const order = readJoinOrder();
    if (order) {
      setMode("join");
      setJoinOrder(order);
    }
  }, []);

  // Lote 159, fora do app: troca o código do "#" pelo rascunho e abre no passo
  // Pagamento, com Cartão marcado. O frete é cotado de novo aqui e o preço sai do
  // catálogo. Sem código, ou se a troca falhar, fica no passo 1 com o carrinho.
  // Lote 293 (G873): recarregar a aba volta de onde a pessoa parou, com o que ficou no
  // sessionStorage (lib/checkout-resume.ts). Os dois caminhos passam pela mesma fila: o
  // rascunho só entra com o carrinho pronto (G885: antes ele entrava com 0 itens, a cotação
  // vazia apagava o frete e a tela dizia "O valor do frete mudou").
  const [draftNote, setDraftNote] = useState<string | null>(null);
  const arrived = useRef(false);
  const [pendingRestore, setPendingRestore] = useState<PendingRestore | null>(null);
  // Esperando a troca do código do app: o checkout guardado da aba não entra antes.
  const appDraft = useRef(false);
  const [appTick, setAppTick] = useState(0);
  // undefined: ainda não lido. null: nada guardado (ou vencido, ou inválido, e já apagado).
  const localResume = useRef<CheckoutResume | null | undefined>(undefined);
  const restoreTaken = useRef(false);
  // Algo foi devolvido à tela: o CEP lembrado do carrinho não entra por cima.
  const restoredSome = useRef(false);
  // Só grava depois de decidir a volta: antes, a tela vazia apagaria o que ficou guardado.
  const resumeSettled = useRef(false);
  // O mesmo, para a tela: o CONTINUAR fica travado até decidir a volta, desde o 1º desenho
  // (#409, QA: a 1280 ele ficava livre por até 50 ms antes da cotação nova começar).
  const [resumeReady, setResumeReady] = useState(false);
  const settleResume = () => {
    resumeSettled.current = true;
    setResumeReady(true);
  };
  // Pedido criado: nada mais é gravado nesta página.
  const orderMade = useRef(false);
  const [restoring, setRestoring] = useState<Restoring | null>(null);
  // #409: a volta passou dos 5 s e foi encerrada. Nada mais do rascunho entra depois disso.
  const resumeGaveUp = useRef(false);
  const restoringNow = useRef<Restoring | null>(null);
  restoringNow.current = restoring;
  const quotingNow = useRef(false);
  quotingNow.current = quoting;
  // G966 (Designer, nota 3): a volta com retirada que passou dos 5 s espera a retirada aqui. Ela
  // só volta marcada se a pessoa não tocou em nada (`touched`): a escolha dela vale mais.
  const latePickup = useRef<Restoring | null>(null);
  const touched = useRef(false);
  const [resumeNote, setResumeNote] = useState<{ step: StepNumber; text: string } | null>(null);
  useEffect(() => {
    localResume.current = loadResume();
  }, []);
  useEffect(() => {
    if (!exitFrom || arrived.current) {
      return;
    }
    arrived.current = true;
    const code = takeDraftCode();
    if (inAppBrowser(navigator.userAgent)) {
      // Ainda dentro do app (a página foi recarregada): não é a chegada lá fora.
      return;
    }
    markExitArrival(exitFrom);
    if (!code) {
      trackInAppExitArrive(exitFrom, "passo1", "carrinho");
      return;
    }
    appDraft.current = true;
    void redeemDraft(code).then((draft) => {
      appDraft.current = false;
      // #409: chegou depois da saída de segurança. O CONTINUAR já soltou e a pessoa pode estar
      // digitando: o rascunho fica de fora, sem trocar a tela no meio e sem entrar duas vezes.
      if (!draft || resumeGaveUp.current) {
        trackInAppExitArrive(exitFrom, "passo1", "codigo");
        setAppTick((n) => n + 1);
        return;
      }
      setPendingRestore({
        source: "app",
        draft,
        // O cofre depende da conta deste navegador: a pessoa confere a entrega antes de pagar.
        step: draft.mode === "vault" ? STEP_DELIVERY : STEP_PAYMENT,
        reached: STEP_PAYMENT,
        payment: "card",
      });
      trackInAppExitArrive(exitFrom, "rascunho", "codigo");
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exitFrom]);

  // Aplica o rascunho (do app ou da aba) só com o carrinho pronto: linhas carregadas e a
  // importação do link terminada. O passo não muda aqui: ele espera a cotação nova.
  useEffect(() => {
    if (importing || lines.length === 0 || restoreTaken.current) {
      return;
    }
    let r = pendingRestore;
    if (!r) {
      if (appDraft.current) {
        return;
      }
      const saved = localResume.current;
      if (saved === undefined) {
        return;
      }
      restoreTaken.current = true;
      if (!saved || !resumeWorthIt(saved)) {
        settleResume();
        return;
      }
      const opens = resumeStep(saved.reached);
      r = { source: "local", draft: saved.draft, step: opens, reached: opens, payment: saved.payment };
    }
    restoreTaken.current = true;
    restoredSome.current = true;
    const { recipient: draftRecipient, ...draftAddress } = r.draft.address;
    // A aba guardou outro carrinho: dados e endereço voltam, a forma de envio não.
    // G1194: menos a retirada, que segue a cotação da loja e volta marcada (resumeEnding).
    const cartChanged = r.source === "local" && !sameCart(r.draft.lines, cartRefs);
    const mode: Mode = resumeMode(r.draft.mode, cartChanged);
    const cep = maskCEP(draftAddress.cep);
    setBuyer(r.draft.buyer);
    setRecipientInput(draftRecipient);
    setMode(mode);
    setJoinOrder(mode === "join" ? r.draft.joinOrder : "");
    setAddress(r.draft.mode === "ship" ? { ...draftAddress, cep } : { ...EMPTY_ADDRESS, cep });
    if (digits(cep).length === 8) {
      // O mesmo CEP: a busca só completa o que estiver vazio.
      void handleCEP(cep, true);
    }
    setCarrierID(null);
    setPayment(r.payment);
    // Uma cotação nova, sempre, mesmo se nada acima mudou o CEP ou o pagamento (CEO, condição e).
    setQuoteTries((n) => n + 1);
    setRestoring({
      source: r.source,
      mode,
      cartChanged,
      // G885 item 2: o serviço desejado fica aqui, longe da limpeza do carrierID.
      wanted: mode === "ship" && r.draft.serviceID > 0 ? r.draft.serviceID : 0,
      cep: digits(cep).length === 8 ? digits(cep) : "",
      step: r.step,
      reached: r.reached,
      carrierAfter: carrierRun.current,
      localAfter: localRun.current,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [importing, lines.length, pendingRestore, appTick]);

  // Lote 264 (G828): a retirada continua igual; só ganha o aviso do Natal até 25/12.
  const christmasClosed = useChristmasClosed();
  // G1064: e o do Ano Novo (31/12 e 01/01), de 26/12 até 01/01, do mesmo jeito.
  // G1476: na variante (a), com o prazo da retirada (newYearPickupNote).
  const newYearClosed = useNewYearClosed(null, true);
  const pickupOption = local.find((s) => isPickup(s.serviceID)) ?? null;
  const joinOption = local.find((s) => isJoin(s.serviceID)) ?? null;
  const vaultOption = local.find((s) => isVault(s.serviceID)) ?? null;
  const chosen: ShippingOption | null =
    mode === "pickup"
      ? pickupOption
      : mode === "join"
        ? joinOption
        : mode === "vault"
          ? vaultOption
          : (carriers?.find((s) => s.serviceID === carrierID) ?? null);
  // B1: o prazo e o mínimo do frete grátis vêm do GET /api/cofre, uma vez, só quando o servidor
  // oferece o cofre. Sem a resposta, o cartão diz só "Sem frete agora." e o mínimo é o do site.
  const [vaultRules, setVaultRules] = useState<{ keepDays: number; freeShippingMinBRL: number } | null>(null);
  const hasVault = vaultOption !== null;
  useEffect(() => {
    if (!hasVault || vaultRules) {
      return;
    }
    let cancelled = false;
    fetch("/api/cofre", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: unknown) => {
        const v = cofreView(data);
        if (!cancelled && v) {
          setVaultRules({ keepDays: v.keepDays, freeShippingMinBRL: v.freeShippingMinBRL });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [hasVault, vaultRules]);
  const vaultKeepDays = vaultRules?.keepDays ?? 0;
  const vaultMinBRL = vaultRules ? vaultRules.freeShippingMinBRL : freeShippingMinBRL;
  const shippingCents = chosen ? cents(chosen.priceBRL) : 0;
  const noCarrier = cepRefused({ hasCEP, quoting, failed: quoteError, carriers });

  // O fim da volta, o mesmo para a cotação nova e para a saída de segurança (#409). O passo, o
  // alcance e o aviso saem de resumeEnding (lib/checkout-resume.ts); aqui só se aplica.
  const endRestore = (r: Restoring, outcome: ResumeEnd, price: string | null, late = false) => {
    const end = resumeEnding(r, outcome, price);
    if (outcome === "same") {
      setCarrierID(r.wanted);
    }
    // G966: o aviso de falha do frete sai quando a cotação deste CEP chegar.
    failedCEP.current = outcome === "failed" && r.mode === "ship" ? r.cep : null;
    if (end.toShip) {
      setMode("ship");
    }
    setStep(end.opens);
    setReached(end.reached);
    if (r.source === "app") {
      // O rascunho do app mantém os avisos de antes (lote 159).
      if (end.back) {
        setDraftNote(DRAFT_LOADED_NOTE);
      } else {
        setDraftNote(null);
        setLinkNote(null);
        setNotice(end.appNotice);
      }
    } else {
      setResumeNote(end.text ? { step: end.opens, text: end.text } : null);
      // A volta já foi contada na saída dos 5 s: a retirada tardia não conta de novo.
      if (!late) {
        trackCheckoutResume(Math.min(end.opens, 3) as 1 | 2 | 3);
      }
    }
    scrollToStep();
    setRestoring(null);
    settleResume();
  };
  // Lote 293 (G885 itens 3 e 4): o passo da volta só sai com a cotação que começou depois do
  // rascunho. Frete igual: abre no passo guardado. Sumiu ou falhou: volta à Entrega.
  useEffect(() => {
    const r = restoring;
    if (!r) {
      return;
    }
    let outcome: ResumeEnd;
    let price: string | null = null;
    if (r.cartChanged && r.mode !== "pickup") {
      outcome = "cart";
    } else if (r.mode === "ship") {
      if (!r.cep || r.wanted <= 0) {
        // Sem CEP ou sem frete escolhido: os dados voltam e a pessoa segue da Entrega.
        outcome = "gone";
      } else {
        if (cepDigits !== r.cep) {
          // A pessoa trocou o CEP antes da cotação voltar: não decide nada por ela.
          setRestoring(null);
          settleResume();
          return;
        }
        if (quoting || carriers === null || carrierRun.current <= r.carrierAfter || carrierDone !== carrierRun.current) {
          return;
        }
        outcome = shippingOutcome(r.wanted, quoteError, carriers);
        const found = carriers.find((s) => s.serviceID === r.wanted);
        if (found) {
          const c = cents(found.priceBRL);
          price = c > 0 ? brl(c) : null;
        }
      }
    } else {
      if (!freshQuote(localRun.current, r.localAfter, localDone)) {
        return;
      }
      // O `joinOption` vem da cotação nova do servidor (POST /api/frete, com a conta da sessão).
      const option = r.mode === "pickup" ? pickupOption : r.mode === "join" ? joinOption : vaultOption;
      outcome = localOutcome(option, localError);
    }
    endRestore(r, outcome, price);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restoring, quoting, carriers, carrierDone, localDone, cepDigits, quoteError, localError, local]);
  // #409 (saída de segurança do CEO): a volta tem 5 s, contados da abertura do checkout. Passou
  // disso, por qualquer motivo, ela acaba aqui. Com o rascunho já na tela, é a cotação que não
  // veio: Entrega com RESUME_QUOTE_FAILED. Sem nada aplicado ainda (código do app lento, carrinho
  // sem carregar), a pessoa já está na Entrega: só solta o CONTINUAR, e o que chegar depois fica de fora.
  useEffect(
    () =>
      resumeGuard(() => {
        if (resumeSettled.current) {
          return;
        }
        resumeGaveUp.current = true;
        restoreTaken.current = true;
        const r = restoringNow.current;
        if (r) {
          // G966: a retirada ainda pode chegar; a cotação por CEP no ar fica com a linha de espera.
          if (r.mode === "pickup") {
            latePickup.current = r;
          }
          endRestore(r, giveUpOutcome(r.mode, quotingNow.current), null);
          return;
        }
        setPendingRestore(null);
        settleResume();
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  // G966 (Designer, nota 3): qualquer toque ou tecla na página vale como escolha da pessoa.
  useEffect(() => {
    const mark = () => {
      touched.current = true;
      latePickup.current = null;
    };
    const events = ["pointerdown", "keydown", "input"] as const;
    for (const ev of events) {
      window.addEventListener(ev, mark, true);
    }
    return () => {
      for (const ev of events) {
        window.removeEventListener(ev, mark, true);
      }
    };
  }, []);
  // G966 (Designer, nota 3): a retirada que respondeu depois dos 5 s volta marcada, como na
  // hora, se a pessoa não mexeu em nada. Senão a resposta fica de fora.
  // G970: aos 5 s a tela ficou sem aviso. Se a retirada falhou de fato, o aviso aparece agora.
  useEffect(() => {
    const r = latePickup.current;
    if (!r || !freshQuote(localRun.current, r.localAfter, localDone)) {
      return;
    }
    latePickup.current = null;
    if (!latePickupTakes({ touched: touched.current, mode, cepNow: cepDigits, cepThen: r.cep, carrierID })) {
      return;
    }
    const outcome = localOutcome(pickupOption, localError);
    if (outcome === "local") {
      setMode("pickup");
    }
    endRestore(r, outcome, null, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localDone, local]);
  // O aviso da volta some quando a pessoa muda de passo.
  useEffect(() => {
    setResumeNote((n) => (n && n.step !== step ? null : n));
  }, [step]);
  // Lote 293: grava na aba ao mudar de passo ou de escolha e ao sair de um campo, nunca a cada
  // tecla. Nada de preço, total, cupom, pedido, cartão, Mercado Pago ou Pix (lib/checkout-resume.ts).
  const resumeSnapshot = useRef<(() => { draft: CheckoutDraft; reached: StepNumber; payment: PaymentMethod }) | null>(null);
  const persistResume = useCallback(() => {
    const snap = resumeSnapshot.current;
    if (!snap || !resumeSettled.current || orderMade.current) {
      return;
    }
    const { draft, reached: at, payment: method } = snap();
    if (draft.lines.length === 0) {
      return;
    }
    saveResume(draft, at, method);
  }, []);
  useEffect(() => {
    persistResume();
  }, [persistResume, step, reached, payment, mode, carrierID]);
  useEffect(() => {
    window.addEventListener("pagehide", persistResume);
    return () => window.removeEventListener("pagehide", persistResume);
  }, [persistResume]);
  const minOrderCents = coupons?.[0]?.minOrderCents;
  const applicable = couponsApplicable(coupons?.length ?? 0, itemsCents, minOrderCents);
  const activeCoupons = (coupons ?? []).filter((c) => selectedCoupons.includes(c.id)).slice(0, applicable);
  // Lote 177: o cupom de novidades desconta só as linhas elegíveis, no preço do pagamento.
  const promoOff = (m: PaymentMethod) => (promo ? promoDiscountCents(promoItemsCents(lines, promo, m), promo) : 0);
  const promoCents = promoOff(payment);
  const discountCents = promo ? promoCents : activeCoupons.reduce((sum, c) => sum + c.valueCents, 0);
  const discountCodes = promo ? [promo.code] : activeCoupons.map((c) => c.code);
  const totalCents = Math.max(itemsCents + shippingCents - discountCents, 0);
  // G969: com a cotação nova no ar e a lista de antes na tela (troca de pagamento), o frete
  // marcado ainda é do outro pagamento. A barra e o resumo mostram o total sem o frete e dizem
  // o que falta; o CONTINUAR segue travado (shipLocked). Nenhum valor novo.
  const shippingWaits = shippingPending(mode, chosen !== null, quoting);
  const shownChosen = shippingWaits ? null : chosen;
  const shownTotalCents = shownTotal(itemsCents, shippingCents, discountCents, shippingWaits);
  // G972: de volta à Entrega na espera, as opções ficam sem o preço do outro pagamento.
  const waitPrice: { price?: string; was?: string } = shippingWaits ? { price: undefined, was: undefined } : {};
  // What the customer pays with each method (lote 167, G534): the items of that method and the
  // chosen service in that method's own quote. Null while that quote has not arrived: the card
  // then shows the items with "+ frete", never the other method's shipping.
  const itemsFor = (m: PaymentMethod) => {
    const items = m === "card" ? cardCents : pixCents;
    const off = promo ? promoOff(m) : activeCoupons.reduce((sum, c) => sum + c.valueCents, 0);
    return Math.max(items - off, 0);
  };
  const shippingFor = (m: PaymentMethod): number | null => {
    if (mode !== "ship" || !chosen) {
      return shippingCents;
    }
    const q = methodQuotes[m];
    return q && q.key === currentQuoteKey ? serviceCents(carrierID, q.carriers) : null;
  };
  const totalFor = (m: PaymentMethod): number | null => {
    const shipping = shippingFor(m);
    if (shipping === null) {
      return null;
    }
    const items = m === "card" ? cardCents : pixCents;
    const off = promo ? promoOff(m) : activeCoupons.reduce((sum, c) => sum + c.valueCents, 0);
    return Math.max(items + shipping - off, 0);
  };
  // Lote 167 (G532, G533): the cart's free shipping count, in the checkout.
  const booster = cartBoosterState(boosterDeal, lines);
  const missingFree = checkoutMissingFreeShipping(
    freeShippingMinBRL,
    pixCents,
    showsEnvelopeNote(lines, Math.round(freeShippingMinBRL * 100) - pixCents),
  );
  const cardCountsPix = cardMissesFreeShipping(freeShippingMinBRL, pixCents, cardCents, booster);
  // Lote 256: a barra do carrinho no checkout. Conta o Pix em qualquer pagamento, como o
  // servidor; só na entrega (retirada e juntar pedido não têm frete).
  const freeBar =
    mode === "ship"
      ? nudgeBar(freeShippingMinBRL, pixCents, showsEnvelopeNote(lines, Math.round(freeShippingMinBRL * 100) - pixCents))
      : null;
  // Com o teclado do iPhone aberto, a barra do total sobe e fica logo acima dele. Menos no
  // CEP (G659): ali ela cobriria as entregas, e não há o que continuar antes de escolher uma.
  const payBar = useRef<HTMLDivElement>(null);
  // G1288: com letra grande, a folga do fim da página acompanha a altura real da barra.
  useBarraFixaMedida(payBar);
  // No celular, a lista de itens só aparece na Revisão: a barra abre a lista em qualquer etapa.
  const [barItems, setBarItems] = useState(false);
  useEffect(() => setBarItems(false), [step]);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) {
      return;
    }
    const place = () => {
      const up = cepFocused() ? 0 : keyboardLift(window.innerHeight, vv);
      if (payBar.current) {
        payBar.current.style.transform = up ? `translateY(-${up}px)` : "";
      }
    };
    // G874 (c): com um campo em foco, a barra não cobre o campo. Depois que o teclado assenta,
    // rola a página o quanto a barra cobre, como um scroll-margin do tamanho da barra. Só na
    // abertura do teclado e na troca de campo: a rolagem da própria pessoa fica como está.
    let settle = 0;
    const keepField = () => {
      const field = document.activeElement;
      const bar = payBar.current?.getBoundingClientRect();
      if (!bar || bar.height === 0 || !(field instanceof HTMLElement) || !isTextField(field)) {
        return;
      }
      const dy = fieldScroll(field.getBoundingClientRect(), bar.top, vv.offsetTop);
      if (dy > 0) {
        window.scrollBy(0, dy);
      }
    };
    const soon = () => {
      window.clearTimeout(settle);
      settle = window.setTimeout(keepField, 250);
    };
    const onResize = () => {
      place();
      soon();
    };
    // Do CEP para outro campo o teclado não muda de tamanho: sem isto a barra não subiria.
    // G874 (c): só campo de texto. No Android, tocar numa opção com o teclado aberto passa o
    // foco para ela antes do clique; subir a barra ali tapava a opção e o toque se perdia.
    const onFocus = (e: FocusEvent) => {
      if (!isTextField(e.target as HTMLElement | null)) {
        return;
      }
      place();
      soon();
    };
    place();
    vv.addEventListener("resize", onResize);
    vv.addEventListener("scroll", place);
    document.addEventListener("focusin", onFocus);
    return () => {
      window.clearTimeout(settle);
      vv.removeEventListener("resize", onResize);
      vv.removeEventListener("scroll", place);
      document.removeEventListener("focusin", onFocus);
    };
  }, []);
  // Lote 256 (G789): enquanto a frase da caixa do topo está à vista acima da barra, a nota da
  // barra não repete o "liberado". A caixa nasce e some com a etapa e o frete, e a barra pode
  // montar depois (risco 1 do CEO: payBar nulo no 1º efeito), então a cada render confere se a
  // frase e a barra olhadas ainda são as mesmas. QA G788: useLayoutEffect mede antes da
  // pintura, então quem abre com a caixa à vista já vê a nota certa no 1º quadro; a rolagem
  // acerta antes do quadro (flushSync).
  // QA G789 (a454667): ao voltar pelo app, a rolagem devolvida é medida no rAF dos primeiros
  // quadros e também acerta antes da pintura (flushSync).
  const topPhrase = useRef<HTMLParagraphElement>(null);
  const [topInView, setTopInView] = useState(false);
  const topShown = useRef(false);
  const watchedTop = useRef<{ phrase: Element | null; bar: Element | null; stop: () => void } | null>(null);
  useLayoutEffect(() => {
    const phrase = topPhrase.current;
    const bar = payBar.current;
    const w = watchedTop.current;
    if (w && w.phrase === phrase && w.bar === bar) {
      return;
    }
    w?.stop();
    const show = (inView: boolean, source: TopSource) => {
      if (inView === topShown.current) {
        return;
      }
      topShown.current = inView;
      if (source === "rolagem" || source === "quadro") {
        flushSync(() => setTopInView(inView));
      } else {
        setTopInView(inView);
      }
    };
    watchedTop.current = { phrase, bar, stop: watchTopPhrase(phrase, bar, show) };
  });
  useEffect(
    () => () => {
      watchedTop.current?.stop();
      watchedTop.current = null;
    },
    [],
  );
  const itemRows = lines.map((l) => (
    // G1349 (design.md "G1349"): com letra grande o preço desce para baixo do nome, à direita.
    // A quebra é do próprio flex: o nome nunca fica com menos de 5rem (cresce com a letra).
    // Com letra normal, a 320 o nome tem 96-108 px e nada muda; 7rem já quebraria.
    <li key={l.sku} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
      <span className="min-w-0 flex-[1_1_5rem]">
        {/* G1345: o nome curto das ETB e do booster 30 JP (lineName), sempre inteiro, sem corte:
            é o último passo antes de pagar, e a 320 o corte deixava a 30 Anos PC igual à 30 Anos. */}
        <span className="break-words text-white">
          {l.qty}× {lineName(l)}
        </span>
        <span className="block truncate text-xs text-muted">{l.meta}</span>
        {promo && promoLineNote(promo, l.sku) && (
          <span className="block text-xs text-brand-soft">{promoLineNote(promo, l.sku)}</span>
        )}
        {l.shipsFrom && (
          <span className="block text-xs font-bold text-brand">{preorderLine({ ...l, shipsFrom: l.shipsFrom })}</span>
        )}
      </span>
      <span className="ml-auto shrink-0 font-pixel text-[10px] text-white">{brl(unitPriceFor(l, payment) * l.qty)}</span>
    </li>
  ));
  const units = unitCount(lines);
  const headingTimer = useRef(0);
  // Mostra o começo da etapa só depois que ela está na tela, e sem rolagem suave: no
  // iPhone, a rolagem se perdia quando a etapa nova era mais curta, e sobrava o rodapé.
  const [stepShown, setStepShown] = useState(0);
  const scrollToStep = useCallback(() => setStepShown((n) => n + 1), []);
  useLayoutEffect(() => {
    if (stepShown === 0) {
      return;
    }
    window.scrollTo({ top: 0, behavior: "instant" });
    window.clearTimeout(headingTimer.current);
    headingTimer.current = window.setTimeout(() => stepHeading.current?.focus({ preventScroll: true }), 250);
  }, [stepShown]);

  // Diz o que falta e leva até lá. O cursor entra já no toque (o iPhone só abre o
  // teclado assim); a rolagem espera a tela redesenhar, às vezes em outra etapa.
  const fieldAt = (name: string) =>
    formRef.current?.querySelector<HTMLElement>(`[name="${name}"], [data-field="${name}"]`);
  const [pointed, setPointed] = useState<{ field: string } | null>(null);
  const showProblem = (at: StepNumber, p: Problem) => {
    trackCheckoutProblem(at, p.field);
    setNotice(p.notice);
    setStep(at);
    setPointed({ field: p.field });
    fieldAt(p.field)?.focus({ preventScroll: true });
  };
  useEffect(() => {
    const el = pointed && fieldAt(pointed.field);
    if (!pointed || !el) {
      return;
    }
    // A troca de etapa ainda pode estar rolando para o topo e levar o cursor ao título.
    window.clearTimeout(headingTimer.current);
    const target = el.querySelector<HTMLElement>('[role="radio"]') ?? el;
    // G971: o frete que falta mostra o CEP junto (ele fica logo acima das opções).
    const from = fieldAt(revealFrom(pointed.field)) ?? el;
    const block = from.closest("label, [data-field]") ?? from.parentElement ?? from;
    const reveal = () => {
      const top = block.getBoundingClientRect().top;
      window.scrollTo({ top: window.scrollY + top - FIELD_GAP, behavior: "instant" });
      // Só desconta o menu do topo onde ele fica preso na tela.
      const menu = document.querySelector("header")?.getBoundingClientRect().bottom ?? 0;
      if (menu > 0) {
        window.scrollBy({ top: -menu, behavior: "instant" });
      }
    };
    target.focus({ preventScroll: true });
    reveal();
    const again = window.setTimeout(() => {
      const { top, bottom } = target.getBoundingClientRect();
      if (top < 0 || bottom > window.innerHeight / 2) {
        reveal();
      }
    }, 400);
    return () => window.clearTimeout(again);
  }, [pointed]);

  const toggleCoupon = (c: CheckoutCoupon) => {
    setSelectedCoupons((prev) => {
      if (prev.includes(c.id)) {
        // G1445: o cupom da carteira é de indicação; o código não vai à medição.
        trackRemoveCoupon();
        return prev.filter((id) => id !== c.id);
      }
      if (prev.length >= applicable) {
        return prev;
      }
      if (promo) {
        trackRemoveCoupon(promo.code);
        setPromo(null);
      }
      trackApplyCoupon(undefined, c.valueCents);
      return [...prev, c.id];
    });
  };

  // G1440: sem conta, o código vai com o CPF da etapa 2 (1 uso por CPF). Com conta, nada muda.
  const promoCPF = accountStatus === "anon" && validCPF(buyer.cpf) ? digits(buyer.cpf) : undefined;

  // G1440: na etapa 3, o código do anúncio já vem no campo, sem aplicar. Só uma vez, e só
  // se a pessoa ainda não digitou nem aplicou nada.
  const adPromoFilled = useRef(false);
  useEffect(() => {
    if (step !== STEP_PAYMENT || adPromoFilled.current) {
      return;
    }
    adPromoFilled.current = true;
    if (!promo && promoInput === "" && adPromoOn()) {
      setPromoInput(AD_PROMO_CODE);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  const applyPromo = async () => {
    const code = promoInput.trim();
    if (!code) {
      setPromoError("Digite o código");
      return;
    }
    setPromoChecking(true);
    setPromoError(null);
    try {
      const found = await checkPromo(code, lines, promoCPF);
      setPromo(found);
      setPromoLinesKey(linesKey);
      setPromoInput("");
      setSelectedCoupons([]);
      trackApplyCoupon(found.code, promoDiscountCents(promoItemsCents(lines, found, payment), found));
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : PROMO_REFUSAL;
      trackCouponError(couponErrorReason(err));
      setPromoError(message);
    } finally {
      setPromoChecking(false);
    }
  };

  // Lote 177: o carrinho mudou com o cupom de novidades aplicado (item novo, item que saiu).
  // Pergunta de novo quais linhas são novidade, para a tela não mostrar um desconto que o pedido não dá.
  useEffect(() => {
    if (!promo || promo.novidadesHoras <= 0 || promoLinesKey === linesKey || lines.length === 0) {
      return;
    }
    let live = true;
    const code = promo.code;
    checkPromo(code, lines, promoCPF)
      .then((found) => {
        if (live) {
          setPromo(found);
          setPromoLinesKey(linesKey);
        }
      })
      .catch((err: unknown) => {
        if (live) {
          const message = err instanceof Error ? err.message : PROMO_REFUSAL;
          trackCouponError(couponErrorReason(err));
          setPromo(null);
          setPromoInput(code);
          setPromoError(message);
        }
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linesKey, promo, promoLinesKey]);

  const removePromo = () => {
    if (promo) {
      trackRemoveCoupon(promo.code);
    }
    setPromo(null);
  };

  // CEP que a pessoa já cotou no carrinho: preenche o endereço e cota de novo.
  // Espera o carrinho carregar (antes disso a tela é a de carrinho vazio).
  const prefilled = useRef(false);
  useEffect(() => {
    if (prefilled.current || lines.length === 0) {
      return;
    }
    prefilled.current = true;
    // Lote 293: o rascunho (da aba ou do app) já traz o CEP.
    if (restoredSome.current || appDraft.current) {
      return;
    }
    const saved = rememberedCEP();
    if (saved && !address.cep) {
      void handleCEP(saved);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines.length]);

  // Cartão recusado com certeza: volta ao pagamento com o Pix marcado e tudo o que a
  // pessoa preencheu, que só existe nesta tela. O pedido novo segue o caminho de sempre,
  // e o servidor cancela o recusado. O aviso do pedido aberto não vale para ele.
  const payByPix = () => {
    if (cardPay) {
      forgetRecentOrder(cardPay.id);
    }
    setCardPay(null);
    setPayment("pix");
    setNotice(null);
    setStep(STEP_PAYMENT);
    scrollToStep();
  };

  // Antes das telas sem item: com o formulário do cartão aberto, o pedido já existe.
  if (cardPay) {
    return (
      <Container narrow className="pb-16 pt-9">
        <CardPaymentPanel
          orderId={cardPay.id}
          number={cardPay.number}
          form={cardPay.form}
          email={buyer.email.trim()}
          initPoint={cardPay.initPoint}
          onPix={payByPix}
        />
      </Container>
    );
  }

  // Enquanto o carrinho do link chega, nada de "Nada para pagar" piscando.
  if (importing) {
    return (
      <Container narrow className="py-16">
        <p role="status" className="text-center font-pixel text-[10px] text-brand-soft animate-blink">
          CARREGANDO SEU CARRINHO...
        </p>
      </Container>
    );
  }

  // Lote 213: o item saiu porque já estava pago. Nas primeiras 2 h o aviso do pedido, em cima,
  // já diz isso.
  const recentShown = recent !== null && recent.kind !== "open";
  const emptyNote = (paid && !recentShown ? paidText(paid) : null) ?? notice ?? linkNote;

  if (lines.length === 0 && soldOut.length > 0) {
    return (
      <Container narrow className="py-9">
        <h1 className="mb-7 font-display text-4xl font-bold leading-none text-white sm:text-[52px]">Checkout</h1>
        <div className="max-w-xl space-y-5">
          {recent && recent.kind !== "open" && recentNotice}
          <SoldOutLines />
        </div>
      </Container>
    );
  }

  if (lines.length === 0) {
    return (
      <Container narrow className="py-16">
        {recent && recent.kind !== "open" && <div className="mx-auto mb-7 max-w-md">{recentNotice}</div>}
        <div
          className="sticker sticker-5 mx-auto flex max-w-md flex-col items-center gap-5 rounded-[18px] bg-outline px-8 py-14 text-center"
          style={{ ["--sh" as string]: "8px" }}
        >
          <h1 className="font-display text-4xl font-bold text-white">
            Nada para pagar
          </h1>
          <p className="font-pixel text-[10px] leading-relaxed text-brand-soft">
            SEU CARRINHO ESTA VAZIO
          </p>
          {emptyNote && <p className="text-sm text-[#c9c9d1]">{emptyNote}</p>}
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

  const setBuyerField = (key: keyof Buyer, value: string) => {
    setBuyer((b) => ({ ...b, [key]: value }));
    if (buyerErrors[key]) {
      setNotice(null);
      setBuyerErrors((e) => ({ ...e, [key]: undefined }));
    }
  };

  const setAddressField = (key: keyof Address, value: string) => {
    setAddress((a) => ({ ...a, [key]: value }));
    if (addressErrors[key]) {
      setNotice(null);
      setAddressErrors((e) => ({ ...e, [key]: undefined }));
    }
  };

  const pickMode = (m: Mode) => {
    setMode(m);
    setNotice(null);
    if (m !== "join") {
      // G906: outra entrega escolhida; recarregar não volta ao "juntar".
      clearJoinOrder();
    }
  };

  const retryQuote = () => {
    setNotice(null);
    setQuoteTries((n) => n + 1);
  };

  // Entrar em "juntar" já abre o teclado no número; sair volta ao título, sem teclado.
  const enterJoin = () => {
    flushSync(() => pickMode("join"));
    fieldAt("joinOrder")?.focus({ preventScroll: true });
    stepHeading.current?.scrollIntoView({ block: "start", behavior: "instant" });
  };
  // Lote 216 (G693): o endereço abre embaixo do cartão marcado, e aparece inteiro acima da
  // barra do total. Se já cabe, a página não anda.
  const showPickupPlace = () =>
    fieldAt("shipping")?.querySelector("[data-escolha-caixa]")?.scrollIntoView({ block: "nearest", behavior: "instant" });
  // O cartão da retirada entra marcado no lugar da linha tocada, e o foco vai com ele.
  const enterPickup = () => {
    flushSync(() => pickMode("pickup"));
    fieldAt("shipping")?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus({ preventScroll: true });
    showPickupPlace();
  };
  const leaveJoin = () => {
    flushSync(() => pickMode("ship"));
    stepHeading.current?.focus();
  };
  // #397: retirada e cofre têm tela própria, sem CEP; a lista tocada some, então a tela volta ao título.
  const showLocal = (m: "pickup" | "vault") => {
    flushSync(() => pickMode(m));
    stepHeading.current?.scrollIntoView({ block: "start", behavior: "instant" });
  };
  // "Prefere receber em casa?": volta ao envio com o foco no CEP, e o título à vista.
  const leaveLocal = () => {
    flushSync(() => pickMode("ship"));
    fieldAt("cep")?.focus({ preventScroll: true });
    stepHeading.current?.scrollIntoView({ block: "start", behavior: "instant" });
  };

  const onCEP = (raw: string) => {
    setNotice(null);
    // Troca direta de um CEP por outro (preenchimento automático): os fretes do antigo saem já.
    if (digits(raw).slice(0, 8) !== cepDigits) {
      setCarriers(null);
      setCarrierID(null);
      // G972: o aviso da retirada que falhou não vale para o CEP novo.
      setResumeNote((n) => noteAfterCEPChange(n));
    }
    if (addressErrors.cep) {
      setAddressErrors((e) => ({ ...e, cep: undefined }));
    }
    void handleCEP(raw);
  };

  // Um passo de cada vez: o CEP, depois como receber, e só então o endereço, que a
  // retirada dispensa.
  const deliveryErrors = (): AddressErrors => {
    const errors = validateAddress(address);
    if (errors.cep) {
      return { cep: errors.cep };
    }
    return chosen ? errors : {};
  };

  // O que falta na Entrega, com o frete na ordem em que a tela mostra.
  const deliveryProblem = (errors: AddressErrors): Problem | null => {
    if (!errors.cep && noCarrier) {
      return { field: "cep", notice: noCarrierNotice(cepDigits) };
    }
    const shipping = chosen
      ? undefined
      : quoteError
        ? "Não conseguimos cotar o frete agora"
        : pickupOption
          ? "Escolha um frete ou a retirada na loja"
          : "Escolha uma opção de frete";
    return addressProblem(address, errors, shipping);
  };

  // Lote 293: o que a aba grava. A função só roda depois, então pode citar o rascunho abaixo.
  resumeSnapshot.current = () => ({ draft: currentDraft(), reached, payment });

  // O rascunho que vai para o navegador de fora: sem preço, cupom nem nada do Mercado Pago.
  const currentDraft = (): CheckoutDraft => ({
    v: 1,
    lines: cartRefs,
    buyer,
    mode,
    address:
      mode === "ship"
        ? { ...address, cep: cepDigits, recipient }
        : { ...EMPTY_ADDRESS, cep: cepDigits, recipient: "" },
    serviceID: chosen?.serviceID ?? 0,
    joinOrder: mode === "join" ? joinOrder.trim() : "",
  });

  const submit = async () => {
    const be = validateBuyer(buyer);
    const ae = mode === "ship" ? deliveryErrors() : {};
    setBuyerErrors(be);
    setAddressErrors(ae);
    // Os campos ficam em outra etapa: volta para ela, já no que falta. Acontece com
    // quem volta, troca o CEP e pula para a Revisão pelos números do topo.
    const delivery = mode === "ship" ? deliveryProblem(ae) : null;
    if (delivery) {
      showProblem(STEP_DELIVERY, delivery);
      return;
    }
    const data = buyerProblem(buyer, be);
    if (data) {
      showProblem(STEP_BUYER, data);
      return;
    }
    if (!chosen) {
      setNotice("Escolha como quer receber.");
      return;
    }
    if (mode === "join" && !/^\d+$/.test(joinOrder.trim())) {
      setJoinError("Número do pedido");
      setNotice("Informe o número do pedido pago que vai junto.");
      return;
    }
    if (cardOutside) {
      // Cartão dentro do app: nenhum pedido é criado aqui.
      openOutside();
      return;
    }
    setSubmitting(true);
    setNotice(null);
    let leaving = false;
    try {
      const res = await fetch("/api/pedido", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lines: payloadLines,
          buyer,
          address: mode === "ship" ? { ...address, cep: cepDigits, recipient } : EMPTY_ADDRESS,
          shipping: {
            serviceID: chosen.serviceID,
            priceBRL: chosen.priceBRL,
            joinOrder: mode === "join" ? Number(joinOrder) : 0,
          },
          couponIds: promo ? [] : activeCoupons.map((c) => c.id),
          promoCode: promo?.code ?? "",
          // Lote 177: as linhas que a tela mostrou com desconto. Se a novidade venceu, volta promo_changed.
          promoSkus: promo ? promoSkusIn(lines, promo) : [],
          marketingOptIn,
          marketingText: MARKETING_TEXT_VERSION,
          paymentMethod: payment,
          deviceId: deviceID(),
        }),
      });
      const data = (await replyBody(res)) as CreateResponse & CheckoutError;
      if (res.ok && data.initPoint) {
        // Lote 293 (condição a): o pedido existe, o checkout guardado na aba some antes do Pix ou do cartão.
        orderMade.current = true;
        forgetResume();
        rememberCartOrder(data.id, payloadLines);
        rememberRecentOrder(data.id, data.number);
        rememberOrderExit(data.id);
        clearJoinOrder();
        trackGenerateLead(totalCents, "mercadopago");
        if (data.cardForm) {
          setCardPay({ id: data.id, number: data.number ?? 0, initPoint: data.initPoint, form: data.cardForm });
          window.scrollTo({ top: 0 });
          return;
        }
        leaving = pixHere;
        window.location.assign(data.initPoint);
        return;
      }
      if (data.error === "price_changed" && data.lines) {
        const prices: Record<string, { price: number; cardPrice: number }> = {};
        for (const l of data.lines) {
          if (typeof l.unitCents === "number") {
            prices[l.sku] = { price: l.unitCents, cardPrice: l.cardCents ?? l.unitCents };
          }
        }
        reprice(prices);
        setNotice("Alguns preços mudaram desde que você montou o carrinho. Confira o total e tente de novo.");
      } else if (data.error === "out_of_stock" && data.lines) {
        const stock = stockFromLines(data.lines);
        setNotice(stockNotice(lines, stock));
        cap(stock);
      } else if (data.error === "join_not_found") {
        setJoinError("Não encontrado");
        setNotice("Não achamos um pedido pago com esse número no seu CPF ou e-mail, ou ele já foi enviado.");
      } else if (data.error === "shipping_changed" && data.services) {
        // Sem resposta da transportadora: a mesma tela da cotação que falhou, com o tentar de novo.
        const failed = data.carriersFailed === true;
        const found = cheapestFirst(carriersOf(data.services));
        setCarriers(failed ? [] : found);
        setQuoteError(failed);
        setCarrierID(null);
        setStep(STEP_DELIVERY);
        scrollToStep();
        setNotice(shippingChangedNotice(failed, found.length, cepDigits));
      } else if (data.error === "promo_changed" && promo && Array.isArray(data.eligibleSkus)) {
        // Lote 177 (T4): a novidade venceu entre aplicar e pagar. Nenhum pedido foi criado:
        // a tela mostra o total novo, e a pessoa confirma de novo.
        const eligible = data.eligibleSkus.filter((s): s is string => typeof s === "string");
        trackCouponError("promo_changed");
        if (eligible.length === 0) {
          const message = data.message ?? NOVIDADES_REFUSAL;
          setPromo(null);
          setPromoInput(promo.code);
          setPromoError(message);
          setNotice(message);
        } else {
          setNotice(promoChangedNote(lines, promoSkusIn(lines, promo), eligible));
          setPromo({ ...promo, eligibleSkus: eligible });
          setPromoLinesKey(linesKey);
        }
      } else if (data.error === "coupon_invalid") {
        trackCouponError(couponReplyReason(data));
        setSelectedCoupons([]);
        setPromo(null);
        setCouponsVersion((n) => n + 1);
        setNotice(data.message ?? "Esse cupom não pôde ser aplicado. Confira seus cupons e tente de novo.");
      } else if (data.error === "login_required") {
        trackCouponError("login_required");
        setSelectedCoupons([]);
        setPromo(null);
        setNotice("Sua sessão expirou. Entre de novo para usar cupons.");
      } else {
        setNotice(orderErrorNotice(data.error, data.previousOrder));
      }
    } catch {
      setNotice("Sem conexão com a loja. Tente de novo em instantes.");
    } finally {
      if (!leaving) {
        setSubmitting(false);
      }
    }
  };

  const whatsapp = () => {
    trackGenerateLead(itemsCents);
    window.open(whatsappURL(buildOrder(lines, itemsCents, promo ? [{ code: promo.code, valueCents: promoCents }] : activeCoupons, mode === "pickup")), "_blank", "noopener");
  };

  const addressNote = manualAddressNote(cepStatus);

  const goTo = (n: StepNumber) => {
    setNotice(null);
    setStep(n);
    scrollToStep();
  };

  // Validates the current step and moves on; the last step pays.
  const next = () => {
    if (step === STEP_BUYER) {
      const be = validateBuyer(buyer);
      setBuyerErrors(be);
      const problem = buyerProblem(buyer, be);
      if (problem) {
        showProblem(STEP_BUYER, problem);
        return;
      }
      trackAddContactInfo(lines, totalCents);
    } else if (step === STEP_DELIVERY) {
      const ae = mode === "ship" ? deliveryErrors() : {};
      setAddressErrors(ae);
      const problem = mode === "ship" ? deliveryProblem(ae) : null;
      if (problem) {
        showProblem(STEP_DELIVERY, problem);
        return;
      }
      if (mode === "join" && !/^\d+$/.test(joinOrder.trim())) {
        setJoinError("Número do pedido");
        showProblem(STEP_DELIVERY, { field: "joinOrder", notice: "Informe o número do pedido pago que vai junto." });
        return;
      }
      if (!chosen) {
        setNotice("Escolha como quer receber.");
        return;
      }
      trackAddShippingInfo(lines, totalCents, measuredTier(mode, shippingLabel(mode, chosen, joinOrder)));
    } else if (cardOutside) {
      // Cartão dentro do app: não segue para a revisão nem cria o pedido.
      openOutside();
      return;
    } else if (step === STEP_PAYMENT) {
      trackAddPaymentInfo(lines, totalCents, payment === "pix" ? "pix" : "credit_card");
    } else {
      void submit();
      return;
    }
    const n = (step + 1) as StepNumber;
    setNotice(null);
    setStep(n);
    setReached((r) => (n > r ? n : r));
    scrollToStep();
  };

  const actionLabel =
    cardOutside && step >= STEP_PAYMENT
      ? "CARTÃO: ABRIR NO NAVEGADOR"
      : step === 4
        ? submitting
          ? pixHere
            ? "GERANDO O PIX..."
            : "ABRINDO PAGAMENTO..."
          : pixHere
            ? "GERAR PIX" // G1098: o mesmo texto da barra do celular (G433)
            : "PAGAR COM MERCADO PAGO"
        : "CONTINUAR";
  const pickupAsCard = pickupIsCard(mode === "pickup", hasCEP && !quoting && carriers !== null);
  // O cofre aparece junto com a retirada, depois da cotação; escolhido, fica mesmo sem CEP.
  const vaultAsCard = pickupIsCard(mode === "vault", hasCEP && !quoting && carriers !== null);
  // #397: retirada ou cofre marcados mostram só o próprio cartão, sem CEP, CALCULAR nem fretes.
  const localScreen = mode === "pickup" || mode === "vault";
  const [deliveryTitle, deliveryHelp] = DELIVERY_TEXT[mode];
  const deliveryLine = mode === "ship" && hasCEP ? null : deliveryHelp;
  // Cotando o frete: espera a cotação antes de seguir (a entrega é a 1ª etapa).
  // Lote 293: e enquanto a volta do checkout guardado não foi decidida.
  // G966: até 5 s. Depois, com "O frete está demorando." na tela, o botão solta. Com a lista de
  // fretes de antes na tela (troca de pagamento), segue esperando: ela é do outro pagamento.
  const slowShown = quoteSlow && !carriers?.length;
  const actionDisabled = submitting || !resumeReady || shipLocked(quoting, slowShown, mode);
  const methodNote =
    payment === "pix" ? "no Pix" : `no cartão, em até ${installments}x${SEM_JUROS}`;
  // Lote 167 (G535): the phone bar's note, short enough for 360px next to the back arrow.
  // Lote 176 (G567): before a shipping is chosen, a cart past the minimum says the free shipping is unlocked.
  // Lote 256 (G789): com a caixa do topo à vista, o "liberado" fica só nela.
  const barNote =
    (topInView ? null : checkoutBarUnlockedNote(payment, !!chosen, freeShippingMinBRL, pixCents)) ??
    checkoutBarNote(payment, installments, INTEREST_FREE, mode === "ship" && !!chosen && shippingCents === 0);
  // The phone bar in 2 floors (Designer, lote 167, item 11): the total on top, the whole width,
  // and back + action under it. Below 360px always (at 320 "R$ 342,36" lost its last digit), and
  // on any phone when the button is "ABRIR NAVEGADOR", which takes ~182px. Otherwise 1 floor.
  const barTwoFloors = cardOutside && step >= STEP_PAYMENT;
  // G874 (d): na Entrega, a barra de baixo só aparece depois de escolhida uma entrega (a
  // retirada conta). Antes, ela cobria o CEP na 1ª tela e tirava o toque das opções logo
  // acima. Ao voltar do passo 2 a escolha continua, e a barra também. Preço, frete e prazo
  // não mudam.
  const showBar = step !== STEP_DELIVERY || chosen !== null;
  // G874 Designer (item 3): na Entrega, a faixa do frete grátis só aparece depois da cotação (ou
  // de uma escolha, como a retirada pelo link). Antes, ela ficava entre os passos e o CEP.
  const topBar = step === STEP_DELIVERY && carriers === null && chosen === null ? null : freeBar;
  // Lote 289 (G880, D1 e D6 do Designer): com o frete grátis já liberado, a caixa do topo sai
  // dos passos 1 a 3. A 320 ela tomava ~100 px da 1ª tela, e no app empurrava o "Pix aqui" e o
  // CEP para baixo da barra. A nota da barra volta a dizer o "liberado" (G789), e o
  // evento de vista da barra (BarViewEvent) continua igual. Com "Faltam R$ X", a caixa fica.
  const topBox = topBar?.kind === "free" ? null : topBar;
  // G874 Designer (itens 2 e 5): CALCULAR FRETE não cota nada. A cotação continua saindo
  // sozinha no 8º dígito; com menos, o botão mostra o que falta e volta o foco ao CEP.
  const askCEP = () => {
    setAddressErrors((e) => ({ ...e, cep: validateAddress(address).cep }));
    fieldAt("cep")?.focus();
  };
  const floors = (two: string, narrow: string) => (barTwoFloors ? two : narrow);
  const deliveryDays = chosen && chosen.serviceID >= 0 ? chosen.deliveryDays : 0;
  const reviewBy = deliveryBy(deliveryDays, lines);
  // G912 (CEO): até a véspera do Natal, a Revisão de uma transportadora mostra só o "não chega", sem a Previsão.
  const reviewMissesChristmas = mode === "ship" && !!chosen && chosen.serviceID >= 0 && mayMissChristmas(deliveryDays, lines);
  // G913 (Lead): a linha acima das opções só quando TODAS as transportadoras cotadas levam o aviso
  // (mayMissChristmas, até a véspera). Se alguma chega a tempo, o aviso fica em cada cartão. Some no dia 25.
  const christmasLine =
    hasCEP && !localScreen && allMissChristmas((carriers ?? []).map((s) => mayMissChristmas(s.deliveryDays, lines)));
  // G913 (CEO): com CEP de Goiânia ou região, até a véspera do Natal, a retirada vai para o 1º lugar. Só muda
  // a ordem: nada vem marcado, e preço, frete e a escolha de cada um seguem iguais.
  // G1476 (design.md, "G1476 · Ano-Novo"): 1 linha acima das opções só quando TODAS as
  // transportadoras têm previsão depois de 31/12, até 31/12 às 23h59. Na variante (a), com CEP de
  // Goiânia e antes do prazo, a retirada sobe para o 1º lugar, também sem vir marcada.
  const newYearLine =
    hasCEP && !localScreen && !christmasLine
      ? newYearShippingLine((carriers ?? []).map((s) => deliveryBy(s.deliveryDays, lines)))
      : null;
  const newYearFirst = pickupFirstForNewYear(cepDigits, !!newYearLine);
  const pickupFirst = pickupFirstForChristmas(cepDigits) || newYearFirst;
  const pickupCard = pickupOption && pickupAsCard && mode !== "vault" && (
    <ChoiceCard
      title="Retirar em Goiânia-GO"
      lines={[...(pickupFirst && christmasLine ? [CHRISTMAS_PICKUP_FIRST_LINE] : []), ...(newYearFirst ? [NEW_YEAR_PICKUP_FIRST_LINE] : []), "Você busca. Dia combinado pelo WhatsApp.", <StoreHoursInline key="horario" capital />]}
      price="GRATIS"
      note={christmasClosed ? christmasClosedNote() : (newYearClosed ?? undefined)}
      selected={mode === "pickup"}
      details={mode === "pickup" && <p className="text-muted">{STORE_ADDRESS_SHORT}</p>}
      onSelect={() => {
        leaveCEP();
        showLocal("pickup");
        requestAnimationFrame(showPickupPlace);
      }}
      // G1316: nome curto e com acento para o leitor de tela; o resto vai como descrição.
      srLabel="Retirar em Goiânia-GO, grátis"
    />
  );

  return (
    // G1369: abaixo de 200 px (só com zoom 200%) o px-5 da página deixava o CEP cortado.
    <Container narrow className="pb-32 pt-2 lg:pb-9 max-[199px]:px-2">
      <Link
        href="/carrinho"
        className="inline-flex min-h-[44px] items-center gap-1 text-sm text-brand-soft underline-offset-4 hover:underline"
      >
        <ChevronLeft size={18} strokeWidth={3} aria-hidden />
        Voltar ao carrinho
      </Link>
      {/* Lote 176 (G566): below 640px the title is for screen readers only and the PLAYER 1 line
          goes, so each step's card starts 78px higher. The computer keeps both. */}
      <h1 className="max-sm:sr-only font-display text-4xl font-bold leading-none text-white sm:text-[52px]">
        Checkout
      </h1>
      <div className="mt-3 hidden font-pixel text-[9px] text-brand sm:block">PLAYER 1 · 4 PASSOS PARA PAGAR</div>

      <div className="mt-2 sm:mt-6">
        <StepIndicator current={step} reached={reached} onGo={goTo} />
      </div>
      {/* Lote 256: no celular o resumo só aparece na Revisão, então a barra fica aqui antes dela.
          É a única no celular: a linha da Entrega (G532) fica só no computador. Sem link próprio:
          o "Voltar ao carrinho" do topo, logo acima, já é o caminho de volta. */}
      <BarViewEvent place="checkout" bar={topBar} />
      {topBox && step !== STEP_REVIEW && (
        <FreeShippingNudgeBar
          bar={topBox}
          pix
          track="bg-outline"
          phraseRef={topPhrase}
          className="mt-3 rounded-[10px] border-2 border-brand bg-surface p-3 lg:hidden"
        />
      )}

      <form
        ref={formRef}
        className="mt-6 grid gap-7 lg:grid-cols-[1.4fr_.6fr] lg:items-start"
        autoComplete="on"
        noValidate
        // Aberta, a lista dos itens cobre o campo com o teclado aberto.
        onFocusCapture={(e) => {
          if (
            e.target instanceof HTMLInputElement ||
            e.target instanceof HTMLTextAreaElement ||
            e.target instanceof HTMLSelectElement
          ) {
            setBarItems(false);
          }
        }}
        // Lote 293: grava o checkout na aba ao sair de um campo, não a cada tecla.
        onBlurCapture={persistResume}
        onSubmit={(e) => {
          e.preventDefault();
          next();
        }}
      >
        <div className="min-w-0 space-y-5">
          {(step === recent?.step || step === STEP_REVIEW) && recentNotice}
          <SoldOutLines />
          {resumeNote && resumeNote.step === step && (
            <p
              role="status"
              data-resume-note
              className="sticker rounded-[12px] bg-royal px-4 py-3 text-[14px] leading-snug text-white [--sh:3px]"
            >
              {resumeNote.text}
            </p>
          )}
          {step === STEP_BUYER && (
            <StepCard step={STEP_BUYER} title="Seus dados" headingRef={stepHeading}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label="Nome completo"
                  name="name"
                  value={buyer.name}
                  onChange={(v) => setBuyerField("name", v)}
                  error={buyerErrors.name}
                  autoComplete="name"
                  className="sm:col-span-2"
                />
                <Field
                  label="E-mail"
                  name="email"
                  value={buyer.email}
                  onChange={(v) => setBuyerField("email", v)}
                  error={buyerErrors.email}
                  inputMode="email"
                  autoComplete="email"
                />
                <Field
                  label="Celular / WhatsApp"
                  name="phone"
                  value={buyer.phone}
                  onChange={(v) => setBuyerField("phone", maskPhone(v, buyer.phone))}
                  error={buyerErrors.phone}
                  inputMode="tel"
                  autoComplete="tel-national"
                  placeholder="(11) 99999-9999"
                  fitLarge
                />
                <Field
                  label="CPF"
                  name="cpf"
                  value={buyer.cpf}
                  onChange={(v) => setBuyerField("cpf", maskCPF(v))}
                  error={buyerErrors.cpf}
                  inputMode="numeric"
                  placeholder="000.000.000-00"
                  fitLarge
                />
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={marketingOptIn}
                  onClick={() => setMarketingOptIn((v) => !v)}
                  className="flex min-h-[44px] items-center gap-3 text-left text-sm text-[#c9c9d1] transition-colors hover:text-white sm:col-span-2"
                >
                  <span
                    aria-hidden
                    className={`sticker flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] [--sh:2px] ${
                      marketingOptIn ? "bg-brand text-white" : "bg-white"
                    }`}
                  >
                    {marketingOptIn && <Check size={14} strokeWidth={3} />}
                  </span>
                  {MARKETING_TEXT}
                </button>
              </div>
            </StepCard>
          )}

          {step === STEP_DELIVERY && linkNote && !draftNote && !resumeNote && (
            <p
              role="status"
              className="sticker rounded-[12px] bg-royal px-4 py-3 text-[14px] leading-snug text-white [--sh:3px]"
            >
              {linkNote}
            </p>
          )}
          {step === STEP_DELIVERY && (
            <StepCard step={STEP_DELIVERY} title={deliveryTitle} headingRef={stepHeading}>
              {/* G874 (d): sem a barra, o aviso que iria nela aparece aqui, no celular. */}
              {!showBar && notice && (
                <p role="alert" className="mb-4 rounded-[8px] bg-brand-soft px-3 py-2 text-xs font-semibold text-outline lg:hidden">
                  {notice}
                </p>
              )}
              {deliveryLine && <p className="-mt-3 mb-4 text-[14px] leading-snug text-[#c9c9d1]">{deliveryLine}</p>}
              {mode === "join" ? (
                <div className="sm:max-w-sm">
                  <Field
                    label="Número do pedido pago"
                    name="joinOrder"
                    value={joinOrder}
                    onChange={(v) => {
                      setJoinOrder(digits(v));
                      setJoinError(null);
                    }}
                    error={joinError ?? undefined}
                    inputMode="numeric"
                    placeholder="ex. 12"
                  />
                  <p className="mt-2 text-[13px] text-muted">
                    Só vale para pedido já pago e ainda não enviado, no mesmo CPF ou e-mail. Vai para o mesmo endereço,
                    numa encomenda só.
                  </p>
                  {localError && !joinOption && (
                    <div className="mt-4 text-sm">
                      <RetryNote onRetry={retryQuote}>Não conseguimos carregar esta opção agora.</RetryNote>
                    </div>
                  )}
                  <ModeLink onClick={leaveJoin}>Escolher outra forma de receber</ModeLink>
                </div>
              ) : (
                <>
                  {!localScreen && (
                    <Field
                      label={cepStatus.state === "loading" ? "Seu CEP · buscando" : "Seu CEP"}
                      name="cep"
                      value={address.cep}
                      onChange={onCEP}
                      error={addressErrors.cep}
                      inputMode="numeric"
                      autoComplete="postal-code"
                      placeholder="00000-000"
                      large
                      fitLarge
                    />
                  )}

                  {localScreen ? null : hasCEP ? (
                    <>
                      <h3 id="receber" className="mb-2.5 mt-5 font-pixel text-[9px] text-brand-soft">
                        ESCOLHA COMO RECEBER
                      </h3>
                      {/* Lote 167 (G532): a conta do carrinho, para o frete cobrado não parecer falha. */}
                      {missingFree && (
                        <p data-linha-frete-entrega className="-mt-1 mb-2 text-[13px] leading-snug text-[#c9c9d1] max-lg:hidden">
                          Faltam <span className="whitespace-nowrap font-bold text-brand">{missingFree.amount}</span> no
                          Pix para o frete grátis.{" "}
                          <Link
                            href="/carrinho"
                            className="-my-[13px] inline-block whitespace-nowrap py-[13px] text-brand-soft underline underline-offset-4"
                          >
                            Voltar ao carrinho
                          </Link>
                        </p>
                      )}
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={askCEP}
                      className="mb-3.5 mt-2.5 flex h-[52px] w-full items-center justify-center rounded-[10px] bg-brand font-pixel text-[10px] text-white"
                    >
                      CALCULAR FRETE
                    </button>
                  )}
                  <div data-field="shipping">
                    {/* G972: de volta à Entrega com a cotação nova no ar, a lista ainda é do outro
                        pagamento. A mesma linha da barra (G969) e as opções sem preço. */}
                    {shippingWaits && (
                      <p data-espera-frete role="status" className="mb-3 text-sm text-brand-soft">
                        {SHIPPING_PENDING_TEXT[payment]}
                      </p>
                    )}
                    {hasCEP && !localScreen && !carriers?.length && (
                      <div className="mb-3 text-sm">
                        {quoting && slowShown ? (
                          <RetryNote onRetry={retryQuote}>{QUOTE_SLOW_TEXT}</RetryNote>
                        ) : quoting || !carriers ? (
                          <p className="font-pixel text-[9px] text-brand-soft animate-blink">CALCULANDO FRETE...</p>
                        ) : quoteError ? (
                          <>
                            <RetryNote onRetry={retryQuote}>Não conseguimos cotar o frete agora.</RetryNote>
                            <WhatsAppLink
                              href={whatsappURL(
                                `${buildOrder(lines, itemsCents)}\nCEP: ${address.cep} (o site não cotou o frete)`,
                              )}
                              origin="checkout_frete_fora"
                              className="mt-2 inline-flex min-h-[48px] items-center text-brand-soft underline underline-offset-4"
                            >
                              ou feche pelo WhatsApp
                            </WhatsAppLink>
                          </>
                        ) : (
                          <div className="text-white">
                            <p>
                              Não achamos frete para o CEP <strong className="whitespace-nowrap">{address.cep}</strong>.{" "}
                              {isCityCEP(cepDigits) ? `Parece ser o CEP geral da cidade. ${USE_STREET_CEP}` : CHECK_CEP}
                            </p>
                            <p className="mt-2 text-muted">
                              Se o CEP estiver certo,{" "}
                              {pickupOption ? "retire na loja em Goiânia ou fale com a gente." : "fale com a gente."}
                            </p>
                            <WhatsAppLink
                              href={whatsappURL(
                                `${buildOrder(lines, itemsCents)}\nCEP: ${address.cep} (o site não achou frete)`,
                              )}
                              origin="checkout_sem_frete"
                              className="inline-flex min-h-[48px] items-center text-brand-soft underline underline-offset-4"
                            >
                              Falar no WhatsApp
                            </WhatsAppLink>
                          </div>
                        )}
                      </div>
                    )}
                    {/* G913 (CEO): 1 linha acima das opções no lugar do aviso repetido em cada transportadora. */}
                    {christmasLine && <p className="mb-3 text-sm font-bold text-white">{christmasShippingLine()}</p>}
                    {newYearLine && <p className="mb-3 text-sm font-bold text-white">{newYearLine}</p>}
                    <div className="grid grid-cols-[minmax(0,1fr)] gap-[9px]" role="radiogroup" aria-label="Como receber">
                      {pickupFirst && pickupCard}
                      {hasCEP &&
                        !localScreen &&
                        carriers?.map((s) => {
                          const free = s.priceBRL === 0;
                          // G614 (lote 192): no cartão, só a data. A 360 "· até N dias úteis" quebra
                          // em 2 linhas; o prazo em dias fica na Revisão.
                          const by = deliveryBy(s.deliveryDays, lines);
                          return (
                            <ChoiceCard
                              key={s.serviceID}
                              title={`${s.company} ${s.name}`}
                              lines={[
                                // Prazo 0 (o servidor não descarta): sem data e sem "até 0 dias úteis".
                                ...(by
                                  ? [`Previsão: ${deliveryLabel(by)}`]
                                  : s.deliveryDays > 0
                                    ? [`${businessDaysLabel(s.deliveryDays)} após a postagem`]
                                    : []),
                                ...(free ? ["frete grátis nesta compra"] : []),
                              ]}
                              price={free ? "GRATIS" : brl(cents(s.priceBRL))}
                              was={free && s.quotedBRL ? brl(cents(s.quotedBRL)) : undefined}
                              note={!christmasLine && mayMissChristmas(s.deliveryDays, lines) ? christmasNote() : undefined}
                              selected={mode === "ship" && s.serviceID === carrierID}
                              onSelect={() => {
                                leaveCEP();
                                setCarrierID(s.serviceID);
                                pickMode("ship");
                              }}
                              {...waitPrice}
                            />
                          );
                        })}
                      {!pickupFirst && pickupCard}
                      {/* Lote 258 B1: o cofre por último, nunca marcado sozinho, e sem "GRATIS": o frete vem no envio. */}
                      {vaultOption && vaultAsCard && mode !== "pickup" && (
                        <ChoiceCard
                          title="Guardar no meu cofre"
                          lines={[cofreCardLine(vaultKeepDays)]}
                          price="R$ 0,00"
                          priceNote="frete depois"
                          note={mode === "vault" ? <VaultNote minBRL={vaultMinBRL} /> : undefined}
                          notePlain
                          selected={mode === "vault"}
                          onSelect={() => {
                            leaveCEP();
                            showLocal("vault");
                          }}
                        />
                      )}
                    </div>
                    {localError && !pickupOption && !(hasCEP && quoteError) && (
                      <div className="mt-3 text-sm">
                        <RetryNote onRetry={retryQuote}>Não conseguimos carregar a retirada na loja.</RetryNote>
                      </div>
                    )}
                  </div>
                  {pickupOption && !pickupAsCard && (
                    <ModeLink onClick={enterPickup}>É de Goiânia-GO? Retire na loja, grátis</ModeLink>
                  )}
                  {localScreen && <ModeLink onClick={leaveLocal}>Prefere receber em casa?</ModeLink>}

                  {/* G651: com o CEP recusado não há o que entregar; o bloco volta com o CEP corrigido. */}
                  {hasCEP && mode === "ship" && !noCarrier && (
                <div className="mt-5 border-t-[3px] border-outline pt-4">
                  <h3 className="mb-3 font-pixel text-[9px] text-brand-soft">ENDERECO DE ENTREGA</h3>
                  {addressNote && (
                    <p role="status" className="mb-4 rounded-[8px] border-[3px] border-brand px-3 py-2 text-sm text-white">
                      {addressNote}
                    </p>
                  )}
                  <div className="grid gap-4 sm:grid-cols-6">
                    <Field
                      label="Rua"
                      name="street"
                      value={address.street}
                      onChange={(v) => setAddressField("street", v)}
                      error={addressErrors.street}
                      autoComplete="address-line1"
                      className="sm:col-span-4"
                    />
                    <Field
                      label="Número"
                      name="number"
                      value={address.number}
                      onChange={(v) => setAddressField("number", v)}
                      error={addressErrors.number}
                      autoComplete="address-line2"
                      className="sm:col-span-2"
                    />
                    <Field
                      label="Complemento"
                      name="complement"
                      value={address.complement}
                      onChange={(v) => setAddressField("complement", v)}
                      placeholder="apto, bloco…"
                      className="sm:col-span-2"
                    />
                    <Field
                      label="Bairro"
                      name="district"
                      value={address.district}
                      onChange={(v) => setAddressField("district", v)}
                      error={addressErrors.district}
                      autoComplete="address-level3"
                      className="sm:col-span-4"
                    />
                    <Field
                      label="Cidade"
                      name="city"
                      value={address.city}
                      onChange={(v) => setAddressField("city", v)}
                      error={addressErrors.city}
                      autoComplete="address-level2"
                      className="sm:col-span-4"
                    />
                    <div className="sm:col-span-2">
                      <UFSelect
                        value={address.state}
                        onChange={(v) => setAddressField("state", v)}
                        error={addressErrors.state}
                      />
                    </div>
                    <Field
                      label="Quem vai receber?"
                      labelNote="(se for outra pessoa)"
                      name="recipient"
                      value={recipientInput}
                      onChange={setRecipientInput}
                      hint={
                        recipient ? "Vai na etiqueta do pacote. Os avisos do pedido continuam indo para você." : undefined
                      }
                      placeholder="Nome e sobrenome"
                      autoComplete="off"
                      maxLength={60}
                      className="sm:col-span-6"
                    />
                  </div>
                </div>
                  )}

                  {joinOption && (
                    <ModeLink onClick={enterJoin}>Já tem um pedido pago? Juntar com ele</ModeLink>
                  )}
                </>
              )}
            </StepCard>
          )}

          {step === STEP_PAYMENT && draftNote && (
            <p
              role="status"
              className="sticker rounded-[12px] bg-royal px-4 py-3 text-[14px] leading-snug text-white [--sh:3px]"
            >
              {draftNote}
            </p>
          )}
          {step === STEP_PAYMENT && (
            <StepCard step={STEP_PAYMENT} title="Pagamento" headingRef={stepHeading}>
              {/* G874 (b): "Pix aqui. Cartão? Abra no navegador." só aqui, no Pagamento. Com o
                  cartão marcado, fica o aviso do cartão (InAppCardNotice) logo abaixo. */}
              {inApp && !cardOutside && <InAppEarlyNotice tried={outsideTried} onOpenBrowser={openOutside} />}
              <div className="grid grid-cols-[minmax(0,1fr)] gap-3" role="radiogroup" aria-label="Forma de pagamento">
                {/* Lote 167: cada card com a cotação da sua forma (G534); valor sem quebrar e
                    itens e frete em duas linhas (G536). */}
                <ChoiceCard
                  title="Pix"
                  lines={["aprovação na hora", ...moneyLines(pixCents, chosen ? shippingFor("pix") : undefined, mode === "vault", mode === "pickup")]}
                  price={brl(totalFor("pix") ?? itemsFor("pix"))}
                  priceNote={totalFor("pix") === null ? "+ frete" : undefined}
                  selected={payment === "pix"}
                  onSelect={() => setPayment("pix")}
                />
                <ChoiceCard
                  title="Cartão de crédito"
                  lines={[
                    INTEREST_FREE ? (
                      <>
                        em até {installments}x
                        {totalFor("card") !== null && (
                          <>
                            {" "}de{" "}
                            <span className="whitespace-nowrap">{brlTogether(Math.round(totalFor("card")! / installments))}</span>
                          </>
                        )}{" "}
                        sem juros
                      </>
                    ) : (
                      `em até ${installments}x · juros, se houver, ${cardInSite ? "no próximo passo" : "na tela do Mercado Pago"}`
                    ),
                    ...moneyLines(cardCents, chosen ? shippingFor("card") : undefined, mode === "vault", mode === "pickup"),
                    ...(cardCountsPix ? [CARD_COUNTS_PIX] : []),
                  ]}
                  price={brl(totalFor("card") ?? itemsFor("card"))}
                  priceNote={totalFor("card") === null ? "+ frete" : undefined}
                  selected={payment === "card"}
                  onSelect={chooseCard}
                />
              </div>
              {inAppNotice}
              <p className="mt-4 text-sm text-muted">
                {cardCents !== pixCents ? "O preço dos itens muda conforme a forma de pagamento. " : ""}
                {/* G432: com o Pix marcado não fala em parcelas nem manda ao Mercado Pago. */}
                {payment === "card"
                  ? cardInSite
                    ? "Você escolhe as parcelas no próximo passo."
                    : "Você escolhe o número de parcelas na tela do Mercado Pago, depois de revisar o pedido."
                  : pixHere
                    ? "No Pix, o QR Code e o código aparecem aqui no site, depois de revisar o pedido."
                    : "No Pix, o QR Code aparece na tela do Mercado Pago, depois de revisar o pedido."}
              </p>

              <div className="mt-6 border-t-[3px] border-outline pt-5">
                <h3 className="mb-3 font-pixel text-[9px] text-brand-soft">CUPONS</h3>
                {accountStatus === "anon" ? (
                  <p className="text-sm text-muted">
                    <Link
                      href="/conta/entrar?next=/checkout"
                      onClick={() => trackLoginPrompt("checkout")}
                      // G1334: 44 px de toque sem mudar a linha. relative: a linha de baixo do
                      // parágrafo não fica por cima da folga (sem ele, o toque cai a 34 px).
                      className="relative -my-[13px] inline-block py-[13px] text-brand-soft underline-offset-4 hover:underline"
                    >
                      Entre com sua conta Collecta
                    </Link>{" "}
                    para usar cupons de indicação.
                  </p>
                ) : coupons === null ? (
                  <p className="font-pixel text-[9px] text-brand-soft animate-blink">CARREGANDO CUPONS...</p>
                ) : (
                  <>
                    {coupons.length === 0 ? (
                      <p className="text-sm text-muted">
                        Você ainda não tem cupons de indicação liberados. Indique amigos no app e ganhe R$ 10 por indicação.
                      </p>
                    ) : (
                      <>
                        <p className="mb-3 text-xs text-muted">
                          1 cupom a cada R$ 100 em itens
                          {applicable < coupons.length ? ` · ${applicable} aplicável${applicable === 1 ? "" : "is"} neste pedido` : ""}
                        </p>
                        <div className="grid gap-3">
                          {coupons.map((c) => {
                            const selected = selectedCoupons.includes(c.id);
                            const disabled = !selected && selectedCoupons.length >= applicable;
                            return (
                              <button
                                key={c.id}
                                type="button"
                                role="checkbox"
                                aria-checked={selected}
                                disabled={disabled}
                                onClick={() => toggleCoupon(c)}
                                className={`sticker flex min-h-[52px] w-full items-center justify-between gap-3 rounded-[10px] px-4 py-3 text-left transition-colors [--sh:3px] ${
                                  selected ? "bg-brand text-white" : "bg-outline text-[#c9c9d1] hover:text-white"
                                } disabled:cursor-not-allowed disabled:opacity-50`}
                              >
                                <span className="min-w-0">
                                  <span className="block truncate font-pixel text-[8px]">{c.code}</span>
                                  <span className={`block text-xs ${selected ? "text-white/90" : "text-muted"}`}>
                                    {selected ? "aplicado" : "toque para aplicar"}
                                  </span>
                                </span>
                                <span className="shrink-0 font-pixel text-[11px]">−{brl(c.valueCents)}</span>
                              </button>
                            );
                          })}
                        </div>
                      </>
                    )}
                  </>
                )}
                {/* G1440: o campo do código vale também sem conta. */}
                {(accountStatus === "anon" || coupons !== null) && (
                  <div className="mt-5">
                    {promo ? (
                      <button
                        type="button"
                        onClick={removePromo}
                        className="sticker flex min-h-[52px] w-full items-center justify-between gap-3 rounded-[10px] bg-brand px-4 py-3 text-left text-white [--sh:3px]"
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-pixel text-[8px]">{promo.code}</span>
                          <span className="block text-xs text-white/90">
                            {promoLabel(promo)} · toque para remover
                          </span>
                        </span>
                        <span className="shrink-0 font-pixel text-[11px]">−{brl(promoCents)}</span>
                      </button>
                    ) : (
                      <div className="flex items-start gap-3">
                        <Field
                          label="Tem um código?"
                          name="promoCode"
                          value={promoInput}
                          onChange={(v) => {
                            setPromoInput(v.toUpperCase());
                            setPromoError(null);
                          }}
                          error={promoError ?? undefined}
                          onEnter={() => void applyPromo()}
                          autoComplete="off"
                          maxLength={40}
                          placeholder="ex. BEMVINDO"
                          className="min-w-0 flex-1"
                        />
                        <button
                          type="button"
                          onClick={() => void applyPromo()}
                          disabled={promoChecking}
                          className="arcade-press sticker mt-6 min-h-[48px] shrink-0 rounded-[10px] bg-brand px-4 py-3 font-pixel text-[9px] text-white [--sh:3px] disabled:cursor-wait disabled:opacity-60"
                        >
                          {promoChecking ? "..." : "APLICAR"}
                        </button>
                      </div>
                    )}
                    {promo && promoUnitsNote(lines, promo) && (
                      <p className="mt-3 text-xs text-brand-soft">{promoUnitsNote(lines, promo)}</p>
                    )}
                    {(selectedCoupons.length > 0 || promo) && (
                      <p className="mt-3 text-xs text-muted">
                        Os cupons não acumulam. Pelo WhatsApp o cupom é conferido manualmente na hora do pagamento.
                      </p>
                    )}
                  </div>
                )}
              </div>
            </StepCard>
          )}

          {step === STEP_REVIEW && (
            <StepCard step={STEP_REVIEW} title="Revisão" headingRef={stepHeading}>
              {inAppNotice && <div className="mb-4">{inAppNotice}</div>}
              {/* G1312: os quadros nunca passam do cartão (minmax(0,1fr)); com letra grande, p-3 no
                  ReviewBlock (@container aqui). */}
              <div className="grid grid-cols-[minmax(0,1fr)] gap-3 @container">
                <ReviewBlock title="Seus dados" onEdit={() => goTo(STEP_BUYER)}>
                  <p>{buyer.name}</p>
                  {/* Lote 176 (G569): one line each, so the phone never breaks in the middle.
                      G1312: com letra grande, quebra só depois do DDD; cada parte inteira. */}
                  <p className="text-muted [overflow-wrap:anywhere]">{buyer.email}</p>
                  <p className="text-muted">
                    {phoneParts(buyer.phone).map((part, i) => (
                      <Fragment key={i}>
                        {i > 0 && " "}
                        <span className="whitespace-nowrap">{part}</span>
                      </Fragment>
                    ))}
                  </p>
                  {/* G1161: para conferir o CPF antes de pagar, só com os 2 últimos blocos. */}
                  {hiddenCPF(buyer.cpf) && (
                    <p className="text-muted">
                      CPF <span className="whitespace-nowrap">{hiddenCPF(buyer.cpf)}</span>
                    </p>
                  )}
                </ReviewBlock>
                <ReviewBlock title="Entrega" onEdit={() => goTo(STEP_DELIVERY)}>
                  <p>
                    {mode === "vault" ? (
                      `${cofreAteTexto(cofreAte(vaultKeepDays))} · frete depois`
                    ) : (
                      <>
                        {shippingLabel(mode, chosen, joinOrder)} ·{" "}
                        {chosen ? (shippingCents === 0 ? "grátis" : brl(shippingCents)) : "—"}
                      </>
                    )}
                  </p>
                  {mode === "pickup" && <PickupPlace />}
                  {mode === "ship" && recipient && (
                    <p className="break-words">
                      Quem recebe: <span className="font-bold">{recipient}</span>
                    </p>
                  )}
                  {mode === "ship" && (
                    <p className="text-muted">
                      {address.street}, {address.number}
                      {address.complement ? ` · ${address.complement}` : ""} · {address.district} · {address.city}/
                      {address.state} · CEP {address.cep}
                    </p>
                  )}
                  {deliveryDays > 0 && !reviewMissesChristmas && (
                    <p className="text-muted">
                      {/* G614: "Previsão: ter, 22/12 · até 5 dias úteis". Sem data, o texto de antes. A 360,
                          "até 10 dias úteis" desce inteiro para a 2ª linha, sem "úteis" sozinho. */}
                      {reviewBy ? (
                        <>
                          {`Previsão: ${deliveryLabel(reviewBy)} · `}
                          <span className="whitespace-nowrap">{businessDaysLabel(deliveryDays)}</span>
                        </>
                      ) : (
                        `Chega em ${businessDaysLabel(deliveryDays)} depois da postagem.`
                      )}
                    </p>
                  )}
                  {/* Lote 272: até a véspera do Natal toda transportadora tem o aviso, também a cotação sem prazo. */}
                  {reviewMissesChristmas && (
                    <p>
                      <strong className="block text-white">{christmasNote()}</strong>
                    </p>
                  )}
                </ReviewBlock>
                <ReviewBlock title="Pagamento" onEdit={() => goTo(STEP_PAYMENT)}>
                  <p>{payment === "pix" ? "Pix · aprovação na hora" : `Cartão de crédito · em até ${installments}x${SEM_JUROS}`}</p>
                  <p className="text-muted">
                    {payment === "pix"
                      ? pixHere
                        ? "O QR Code e o código copia e cola aparecem na próxima tela, aqui no site."
                        : "O QR code do Pix aparece na tela do Mercado Pago."
                      : cardInSite
                        ? "Você escolhe as parcelas no próximo passo."
                        : "Você escolhe as parcelas na tela do Mercado Pago, que mostra o valor de cada uma."}
                  </p>
                  {/* Lote 176 (G570): the 2-hour hold next to the payment, Pix only (the card's
                      text already speaks of it). */}
                  {payment === "pix" && (
                    <p className="text-muted">Os itens ficam reservados por 2 horas depois que você gera o Pix.</p>
                  )}
                </ReviewBlock>
              </div>
            </StepCard>
          )}
          {/* First step only, under the form: the pay bar stays fixed on the phone. */}
          {step === STEP_DELIVERY && <TrustBlock origin="checkout" />}
        </div>

        <div
          className={`sticker sticker-5 min-w-0 rounded-[16px] bg-outline p-5 sm:p-[26px] lg:sticky lg:top-24 ${
            step === 4 ? "" : "hidden lg:block"
          }`}
          style={{ ["--sh" as string]: "8px" }}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="font-pixel text-[11px] text-brand-soft">RESUMO</div>
            {/* No celular a lista só aparece na Revisão, longe do "Voltar ao carrinho" do topo. */}
            <Link
              href="/carrinho"
              className="-my-3 inline-flex min-h-11 items-center text-sm text-brand-soft underline underline-offset-4"
            >
              Editar carrinho
            </Link>
          </div>
          {/* Lote 256: a mesma barra do carrinho, desde a Entrega, antes de escolher o frete. */}
          {freeBar && (
            <FreeShippingNudgeBar bar={freeBar} pix track="bg-outline" className="mt-4 rounded-[10px] border-2 border-brand bg-surface p-3" />
          )}

          <ul className="mt-4 space-y-2 text-sm">{itemRows}</ul>

          <dl className="mt-5 space-y-3 border-t-[3px] border-brand pt-5 text-[15px]">
            <Row label="Itens" value={brl(itemsCents)} />
            <Row
              label={shippingLabel(mode, chosen, joinOrder)}
              city={mode === "pickup" ? "Goiânia-GO" : undefined}
              value={
                shippingWaits
                  ? "calculando..."
                  : chosen
                  ? mode === "vault"
                    ? "frete depois"
                    : shippingCents === 0
                      ? "Grátis"
                      : brl(shippingCents)
                  : `escolha na etapa ${STEP_DELIVERY}`
              }
            />
            {discountCents > 0 && (
              <Row
                label={`Cupom${discountCodes.length > 1 ? "s" : ""} · ${discountCodes.join(", ")}`}
                value={`−${brl(discountCents)}`}
              />
            )}
          </dl>

          <div className="my-5 border-t-[3px] border-brand" />

          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <span className="font-pixel text-[10px] text-white">{shownChosen ? "TOTAL" : "TOTAL SEM O FRETE"}</span>
            <span className="font-pixel text-[18px] text-brand sm:text-[22px]">{brl(shownTotalCents)}</span>
          </div>
          <p className="mt-2 text-xs text-muted">{shippingWaits ? SHIPPING_PENDING_TEXT[payment] : methodNote}</p>
          {preorder && (
            <p className="mt-3 rounded-[8px] border-[3px] border-brand px-3 py-2 text-xs text-white">
              {preorder}
            </p>
          )}

          {notice && (
            <p
              role="alert"
              className="sticker mt-4 hidden rounded-[10px] bg-brand-soft px-3 py-2 text-xs font-semibold text-outline [--sh:3px] lg:block"
            >
              {notice}
            </p>
          )}

          <button
            type="submit"
            disabled={actionDisabled}
            className="mt-5 hidden w-full rounded-[10px] border-4 border-white bg-brand px-6 py-3.5 font-pixel text-[11px] text-white transition-transform hover:-translate-y-0.5 disabled:cursor-wait disabled:opacity-60 lg:block"
            style={{ boxShadow: "0 0 0 4px #0b0b0c" }}
          >
            {actionLabel}
          </button>
          {step > 1 && (
            <button
              type="button"
              onClick={() => goTo((step - 1) as StepNumber)}
              className="mt-3 hidden min-h-[44px] w-full text-center text-sm text-muted underline-offset-4 hover:text-brand-soft hover:underline lg:block"
            >
              Voltar
            </button>
          )}
          {step === 4 && (
            <>
              <button
                type="button"
                onClick={whatsapp}
                className="mt-4 block min-h-[44px] w-full rounded px-2 py-2 text-center text-xs text-muted underline-offset-4 hover:text-brand-soft hover:underline"
              >
                ou feche o pedido pelo WhatsApp
              </button>
              {/* G1034: o selo segue o carrinho (G1029), em letra normal. Só do sm para cima.
                  text-balance: a frase que quebra fica em 2 linhas parecidas, sem 1 palavra sozinha. */}
              <p className="mt-3 hidden text-balance text-center text-xs text-muted sm:block">
                {pixHere
                  ? "O QR Code aparece na próxima tela."
                  : cardInSite && payment === "card"
                    ? "Pagamento seguro pelo Mercado Pago."
                    : "Você vai pagar no site do Mercado Pago."}
                <br />
                Estoque reservado por 2 horas.
              </p>
            </>
          )}
        </div>

        {/* Phone: the total and the next action always visible at the bottom. barra-fixa
            (globals.css) opens its room at the end of the page, so the footer is not covered;
            barra-checkout and barra-fixa-dois open more for the 2 floors (lote 167, item 11).
            G874 (d): on Entrega only after a delivery is chosen (showBar). */}
        {showBar && (
          <div
            ref={payBar}
            className={`barra-fixa barra-checkout ${barTwoFloors ? "barra-fixa-dois " : ""}fixed inset-x-0 bottom-0 z-40 border-t-4 border-brand bg-outline px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 lg:hidden @container`}
          >
            {barItems && (
              <div id="checkout-bar-itens" className="mb-3 border-b-[3px] border-[#3a3a42] pb-2">
                <ul className="max-h-[40vh] space-y-2 overflow-y-auto text-sm">
                  {itemRows}
                  {chosen && mode === "vault" && (
                    <li data-barra-frete className="flex items-start justify-between gap-3">
                      <span className="min-w-0 text-white">{shippingLabel(mode, chosen, joinOrder)}</span>
                      {/* Lote 258 B1: o frete do cofre é cobrado no envio, nunca "GRATIS" aqui. */}
                      <span className="shrink-0 font-pixel text-[10px] text-white">FRETE DEPOIS</span>
                    </li>
                  )}
                  {chosen && mode !== "vault" && (
                    <li data-barra-frete className="flex items-start justify-between gap-3">
                      <span className="min-w-0 text-white">{shippingLabel(mode, chosen, joinOrder)}</span>
                      <span className="shrink-0 font-pixel text-[10px] text-white">
                        {/* Pixel font has no accents (brand rule), same as the delivery options. */}
                        {shippingWaits ? "CALCULANDO..." : shippingCents === 0 ? "GRATIS" : brl(shippingCents)}
                      </span>
                    </li>
                  )}
                </ul>
                <Link
                  href="/carrinho"
                  className="inline-flex min-h-11 items-center text-sm text-brand-soft underline underline-offset-4"
                >
                  Editar carrinho
                </Link>
              </div>
            )}
            {notice && (
              <p role="alert" className="mb-2 rounded-[8px] bg-brand-soft px-3 py-2 text-xs font-semibold text-outline">
                {notice}
              </p>
            )}
            {step === 4 && beforePaying && (
              <p className="mb-2 rounded-[8px] border-2 border-brand px-2.5 py-1.5 text-[11px] leading-snug text-white">
                {beforePaying}
              </p>
            )}
            <div data-barra-andares={barTwoFloors ? "2" : undefined} className={`flex items-center gap-3 ${floors("flex-wrap", "max-[359px]:flex-wrap @max-[17em]:flex-wrap")}`}>
              {step > 1 && (
                <button
                  type="button"
                  onClick={() => goTo((step - 1) as StepNumber)}
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[10px] border-[3px] border-[#3a3a42] text-[#c9c9d1]"
                  aria-label="Voltar para a etapa anterior"
                >
                  <ChevronLeft size={22} strokeWidth={3} aria-hidden />
                </button>
              )}
              {/* O total toca e abre os itens: no celular a lista fica só na Revisão. */}
              <button
                type="button"
                onClick={() => setBarItems((v) => !v)}
                aria-expanded={barItems}
                aria-controls="checkout-bar-itens"
                className={`min-w-0 flex-1 text-left ${floors("order-first basis-full min-h-11", "min-h-12 max-[359px]:order-first max-[359px]:basis-full max-[359px]:min-h-11 @max-[17em]:order-first @max-[17em]:basis-full @max-[17em]:min-h-11")}`}
              >
                {/* G1307/G1311: com letra grande (@max-[17em], a barra é @container) a barra fica em
                    2 andares em qualquer largura, e o total volta ao arranjo de 1 andar: rótulo e
                    itens em cima, preço inteiro embaixo. A 100% nunca liga (17em = 272 px).
                    Lote 289 (G880, D1 do Designer): na barra de 2 andares (abaixo de 360, ou com o
                    ABRIR NAVEGADOR) o "3 itens ^" sobe para a linha do preço: "TOTAL R$ X  3 itens ^".
                    Sai uma linha inteira da barra. Em 1 andar fica como era: rótulo e itens em cima,
                    preço embaixo. Os textos e a conta não mudam. */}
                <span className="grid grid-cols-[auto_1fr_auto] items-center gap-x-2">
                  <span className="col-start-1 row-start-1 font-pixel text-[8px] leading-tight text-muted">
                    {shownChosen ? "TOTAL" : "SEM O FRETE"}
                  </span>
                  <span
                    className={`row-start-1 inline-flex items-center gap-0.5 whitespace-nowrap text-[13px] font-semibold text-brand-soft underline underline-offset-2 ${floors("col-start-3 justify-self-end @max-[17em]:col-start-2 @max-[17em]:justify-self-start", "col-start-2 justify-self-start max-[359px]:col-start-3 max-[359px]:justify-self-end @max-[17em]:col-start-2 @max-[17em]:justify-self-start")}`}
                  >
                    {unitsLabel(units)}
                    {barItems ? <ChevronDown size={16} aria-hidden /> : <ChevronUp size={16} aria-hidden />}
                  </span>
                  <span
                    className={`whitespace-nowrap font-pixel text-[13px] text-brand ${floors("col-start-2 row-start-1 @max-[17em]:col-span-3 @max-[17em]:col-start-1 @max-[17em]:row-start-2", "col-span-3 col-start-1 row-start-2 max-[359px]:col-span-1 max-[359px]:col-start-2 max-[359px]:row-start-1 @max-[17em]:col-span-3 @max-[17em]:col-start-1 @max-[17em]:row-start-2")}`}
                  >
                    {brl(shownTotalCents)}
                  </span>
                  {/* G969 (AJUSTE da Designer, 360 Chrome e 390 WebKit): na barra de 1 andar, a linha de
                      espera desce em 2 linhas em vez de cortar com "…". Fora da espera, como era. */}
                  <span
                    className={`col-span-3 col-start-1 min-w-0 text-[11px] text-muted ${shippingWaits && !barTwoFloors ? BAR_WAIT_LINES : floors("row-start-2 line-clamp-2 @max-[17em]:row-start-3", "row-start-3 block truncate max-[359px]:row-start-2 max-[359px]:line-clamp-2 max-[359px]:whitespace-normal @max-[17em]:row-start-3 @max-[17em]:line-clamp-2 @max-[17em]:whitespace-normal")}`}
                  >
                    {shippingWaits ? SHIPPING_PENDING_TEXT[payment] : barNote}
                  </span>
                </span>
              </button>
              <button
                type="submit"
                disabled={actionDisabled}
                className={`min-h-[48px] shrink-0 rounded-[10px] bg-brand px-4 font-pixel text-[10px] text-white disabled:cursor-wait disabled:opacity-60 ${floors("flex-1", "max-[359px]:flex-1 @max-[17em]:flex-1")}`}
              >
                {cardOutside && step >= STEP_PAYMENT
                  ? "ABRIR NAVEGADOR"
                  : step === 4
                    ? submitting
                      ? pixHere
                        ? "GERANDO..."
                        : "ABRINDO..."
                      : pixHere
                        ? "GERAR PIX" // G433: diz que vem o QR, não que cobra agora
                        : "PAGAR"
                    : "CONTINUAR"}
              </button>
            </div>
          </div>
        )}
      </form>
    </Container>
  );
}

/** Onde e quando retirar, no cartão marcado e na Revisão, sem link: aqui a pessoa confere e paga.
 * Hora não quebra no meio. */
export function PickupPlace() {
  return (
    <>
      <p className="text-muted">{STORE_ADDRESS_SHORT}</p>
      <ChristmasClosedNote retirada className="font-bold text-white" />
      <p className="text-muted">
        <StoreHoursInline capital />
      </p>
    </>
  );
}

/** Lote 167 (G536): "itens R$ 299,99" and "+ frete R$ 30,97" (or "+ frete grátis") as two
 * lines, each value kept whole. `shipping` undefined: nothing chosen yet, so no shipping line;
 * null: that method's quote has not arrived, so the price shows "+ frete" instead.
 * Lote 216 (G692): a retirada diz a cidade em vez de "+ frete grátis", e só quebra antes dela. */
export function moneyLines(
  itemsCents: number,
  shipping: number | null | undefined,
  later = false,
  pickup = false,
): React.ReactNode[] {
  const out: React.ReactNode[] = [<span key="itens" className="whitespace-nowrap">itens {brlTogether(itemsCents)}</span>];
  if (later && shipping !== undefined && shipping !== null) {
    // Lote 258 B1: no cofre o frete é cobrado no envio, nunca "grátis" aqui.
    out.push(
      <span key="frete" className="whitespace-nowrap">
        + frete depois
      </span>,
    );
  } else if (pickup && shipping === 0) {
    out.push(
      <Fragment key="frete">
        {/* G1313: com letra grande, "grátis" pode descer sozinho; "Goiânia-GO," fica inteiro. */}
        <span className="whitespace-nowrap">+ retirada em</span>{" "}
        <span className="whitespace-nowrap">Goiânia-GO,</span> grátis
      </Fragment>,
    );
  } else if (shipping !== undefined && shipping !== null) {
    out.push(
      <span key="frete" className="whitespace-nowrap">
        + frete {shipping === 0 ? "grátis" : brlTogether(shipping)}
      </span>,
    );
  }
  return out;
}

export function shippingLabel(mode: Mode, chosen: ShippingOption | null, joinOrder: string): string {
  if (mode === "pickup") {
    return "Retirada em Goiânia-GO";
  }
  if (mode === "vault") {
    return "Guardar no meu cofre";
  }
  if (mode === "join") {
    return joinOrder ? `Junto com o pedido #${joinOrder}` : "Junto com outro pedido";
  }
  return chosen ? `Frete · ${serviceLabel(chosen.company, chosen.name)}` : "Frete";
}

/** A nota do cofre escolhido, com "Meu cofre" em negrito (Designer, lote 258). */
function VaultNote({ minBRL }: { minBRL: number }) {
  const nota = cofreNota(minBRL > 0 ? freeShippingMinLabel(minBRL) : "");
  return (
    <>
      {nota.antes}
      <strong className="font-bold">{nota.forte}</strong>
      {nota.depois}
    </>
  );
}

function RetryNote({ onRetry, children }: { onRetry: () => void; children: React.ReactNode }) {
  return (
    <div role="status">
      <p className="text-white">{children}</p>
      <button
        type="button"
        onClick={onRetry}
        className="arcade-press sticker mt-3 min-h-[48px] rounded-[10px] bg-royal px-5 font-pixel text-[10px] text-white [--sh:4px]"
      >
        TENTAR DE NOVO
      </button>
    </div>
  );
}

/** O campo do CEP está em uso, com o teclado do celular aberto nele. */
function cepFocused(): boolean {
  return document.activeElement?.getAttribute("name") === "cep";
}

// No iPhone, tocar numa opção não tira o foco do campo: sem isto o teclado ficaria aberto e
// esconderia o total e o CONTINUAR.
function leaveCEP() {
  if (cepFocused()) {
    (document.activeElement as HTMLElement).blur();
  }
}

function ModeLink({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mt-1 flex min-h-[44px] items-center text-left text-sm text-brand-soft underline underline-offset-4"
    >
      {children}
    </button>
  );
}

function Row({ label, value, city }: { label: string; value: string; city?: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      {/* city: o fim da frase, que desce inteiro para a 2ª linha em vez de ser cortado (lote 216). */}
      <dt className={`${city ? "min-w-0" : "truncate"} text-[#c9c9d1]`}>
        {city ? label.slice(0, -city.length) : label}
        {city && <span className="whitespace-nowrap">{city}</span>}
      </dt>
      <dd className="shrink-0 text-white">{value}</dd>
    </div>
  );
}
