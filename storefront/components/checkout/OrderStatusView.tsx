"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import CopyButton from "@/components/account/CopyButton";
import CardPaymentPanel from "@/components/checkout/CardPaymentPanel";
import PixPanel from "@/components/checkout/PixPanel";
import ReviewBox from "@/components/checkout/ReviewBox";
import ChristmasClosedNote from "@/components/chrome/ChristmasClosedNote";
import TrackedLink from "@/components/chrome/TrackedLink";
import WhatsAppLink from "@/components/chrome/WhatsAppLink";
import ArtViewer from "@/components/ui/ArtViewer";
import Container from "@/components/ui/Container";
import { useAccount } from "@/lib/account";
import { useAccountWait } from "@/lib/account-wait";
import {
  accountParam,
  purchaseCoupon,
  trackPurchase,
  trackViewOrder,
  trackViewOrderArt,
  trackWhatsAppContact,
} from "@/lib/analytics";
import { bankWaiting, clearChallenge } from "@/lib/bank-challenge";
import { buyAgainLines, buyAgainView, type AgainLine } from "@/lib/buy-again";
import type { CardForm } from "@/lib/card-in-site";
import { awaitingCard, clearCardSent } from "@/lib/card-sent";
import { useCart } from "@/lib/cart";
import { cartLink, decodeCart, encodeCart } from "@/lib/inapp";
import { markCartOrderHeld } from "@/lib/cart-order";
import { forgetOrderExit, orderExitApp } from "@/lib/checkout-draft";
import { purchaseOnce } from "@/lib/purchase-once";
import {
  ORDER_STORAGE_PREFIX,
  cents,
  isJoin,
  isPickup,
  isVault,
  serviceLabel,
  supersededLine,
  supersededNumber,
  type PublicOrder,
} from "@/lib/checkout";
import { cofreAteTexto, cofreData } from "@/lib/cofre";
import { brl, pixelText } from "@/lib/format";
import { correiosTrackingURL, openCorreiosTracking, orderSituation, plainCode, talkButtonFits, type TextPart } from "@/lib/order-situation";
import {
  CHECK_HELP,
  CHECK_HELP_OVER,
  overRefusedText,
  type OverAction,
  CHECKING_MIN_MS,
  DOWN_AFTER,
  POLL_LIMIT,
  STORE_DOWN,
  answerFor,
  nextPoll,
  pendingText,
  type CheckAnswer,
} from "@/lib/order-waiting";
import { paymentToAsk, pixStage } from "@/lib/pix-in-site";
import { orderLine, orderNote } from "@/lib/preorder";
import { retryAction } from "@/lib/order-retry";
import { refusedText } from "@/lib/refused-text";
import { forgetRecentOrder } from "@/lib/recent-order";
import { fetchStock, TAP_CHECK_MS } from "@/lib/stock-now";
import { openRange, STORE, STORE_HOURS, STORE_MAPS_URL, STORE_WHATSAPP_URL } from "@/lib/store";
import { openOrderMessage, openOrderWhatsApp, openPickupWhatsApp, whatsappURL, type OrderMessageKind } from "@/lib/whatsapp";

// Abrir a página: a primeira consulta e mais três. Se a loja demorar em vez de errar, o
// aviso aparece do mesmo jeito, e a resposta que chegar depois ainda abre o pedido.
const RETRY_MS = 3000;
const RETRIES = 3;
const GIVE_UP_MS = 14000;
// Cada consulta espera esta responder, falhar ou passar disto. Com a página aberta, a
// próxima conta daqui; na abertura, passar disto conta como falha e vai para a próxima
// das três (G565: antes a primeira não tinha prazo e a tela ficava em "carregando").
const ANSWER_MS = 10000;

type Phase = "loading" | "missing" | "unreachable" | "ready";

export default function OrderStatusView({
  id,
  paymentID,
}: {
  id: string;
  paymentID?: string;
}) {
  const { settle } = useCart();
  const [order, setOrder] = useState<PublicOrder | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [polls, setPolls] = useState(0);
  const [pollsFrom, setPollsFrom] = useState(0);
  const [deadline, setDeadline] = useState(0);
  const [checking, setChecking] = useState(false);
  const askPayment = useRef(false);
  const pixPayment = useRef<number | undefined>(undefined);
  // Consultas sem resposta com a página aberta.
  const [misses, setMisses] = useState(0);
  const [opening, setOpening] = useState({ round: 0, left: RETRIES });
  const opened = useRef(false);
  const settled = useRef(false);
  const bought = useRef(false);
  const { status: accountStatus } = useAccount();
  // G1447: a compra espera a conta no máximo 1,5 s (lib/account-wait.ts).
  const accountReady = useAccountWait(accountStatus);
  const router = useRouter();
  // TENTAR DE NOVO depois de recusa no site: o cartão do site abre aqui, com o formulário
  // guardado no toque (a página pode mudar de situação enquanto ele está aberto).
  const [retryCard, setRetryCard] = useState<CardForm | null>(null);
  const viewed = useRef(false);
  // Consultas seguidas sem resposta: a partir de DOWN_AFTER, a página diz que não consegue
  // falar com a loja. Zera na primeira resposta.
  const [down, setDown] = useState(0);
  // O que o último toque em JA PAGUEI respondeu, e a hora do toque que ainda espera resposta.
  const [answer, setAnswer] = useState<CheckAnswer>(null);
  const tapped = useRef<number | null>(null);
  const checkingTimer = useRef(0);

  // A primeira consulta que termina depois do toque responde a ele, com o botão em
  // "CONFERINDO..." por pelo menos CHECKING_MIN_MS. Sem toque, o botão volta na hora.
  const finishCheck = (result: CheckAnswer) => {
    const at = tapped.current;
    if (at === null) {
      setChecking(false);
      return;
    }
    tapped.current = null;
    window.clearTimeout(checkingTimer.current);
    checkingTimer.current = window.setTimeout(() => {
      setChecking(false);
      setAnswer(result);
    }, Math.max(0, at + CHECKING_MIN_MS - Date.now()));
  };

  useEffect(() => () => window.clearTimeout(checkingTimer.current), []);

  useEffect(() => {
    let cancelled = false;
    let retry = 0;
    // Só a primeira consulta da abertura leva o payment_id da volta do Mercado Pago. Se ela
    // falhar (MP lento passa do prazo), as próximas leem o pedido gravado, e o pago chega
    // pelo aviso do MP: a tela não fica em "não abriu" por causa do MP (G565).
    const firstTry = opening.round === 0 && opening.left === RETRIES;
    const fromURL = paymentID && !opened.current && firstTry ? paymentID : undefined;
    const payment = paymentToAsk(polls, askPayment.current, fromURL, pixPayment.current);
    askPayment.current = false;
    const query = payment ? `?payment_id=${payment}` : "";
    const giveUp = new AbortController();
    const late = window.setTimeout(() => giveUp.abort(), ANSWER_MS);
    fetch(`/api/pedido/${id}${query}`, { cache: "no-store", signal: giveUp.signal })
      .then(async (res) => {
        if (res.status === 404) {
          throw new Error("missing");
        }
        if (!res.ok) {
          throw new Error("retry");
        }
        return (await res.json()) as PublicOrder;
      })
      .then((o) => {
        if (cancelled) {
          return;
        }
        opened.current = true;
        pixPayment.current = o.pix?.paymentId;
        setDeadline(Date.now() + (o.pix?.secondsLeft ?? 0) * 1000);
        setOrder(o);
        setPhase("ready");
        setDown(0);
        finishCheck(answerFor(o.status));
        if (!viewed.current) {
          viewed.current = true;
          trackViewOrder(o.status, o.totals.totalBRL, o.totals.discountBRL > 0);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) {
          return;
        }
        if (err instanceof Error && err.message === "missing") {
          setPhase("missing");
          finishCheck(null);
        } else if (opened.current) {
          setMisses((n) => n + 1);
          setDown((n) => n + 1);
          finishCheck("failed");
        } else if (opening.left > 0) {
          // Depois da consulta com payment_id (até 9 s no servidor), a próxima, sem ele, vai
          // na hora: cabe com folga antes dos 14 s em que a tela desiste.
          const wait = fromURL ? 0 : RETRY_MS;
          retry = window.setTimeout(() => setOpening((o) => ({ ...o, left: o.left - 1 })), wait);
          finishCheck(null);
        } else {
          setPhase("unreachable");
          finishCheck(null);
        }
      });
    return () => {
      cancelled = true;
      window.clearTimeout(retry);
      window.clearTimeout(late);
    };
  }, [id, paymentID, polls, opening]);

  useEffect(() => {
    const t = setTimeout(() => setPhase((p) => (p === "loading" ? "unreachable" : p)), GIVE_UP_MS);
    return () => clearTimeout(t);
  }, [opening.round]);

  const confirming = order !== null && awaitingCard(order.id, order.status, order.cardOpen);
  // O banco pediu a confirmação nesta aba, há menos de 5 minutos, e o pedido segue esperando
  // o cartão. Lido a cada resposta da loja: passado o prazo, a próxima consulta já mostra a
  // tela de "estamos confirmando". Com o Mercado Pago analisando, também.
  const bank = order && confirming && order.status === "pending" && !order.cardReview ? bankWaiting(order.id) : null;

  useEffect(() => {
    if (order && !confirming) {
      clearCardSent(order.id);
    }
  }, [order, confirming]);

  // Recusado: o carrinho volta a avisar o esgotado só quando o servidor diz que o pedido
  // não segura mais os itens. Recusa na página do Mercado Pago segura até o prazo (lote 116).
  useEffect(() => {
    if (order?.status === "failed" && !confirming) {
      markCartOrderHeld(order.id, order.held === true);
    }
  }, [order, confirming]);

  useEffect(() => {
    if (order && !bank) {
      clearChallenge(order.id);
    }
  }, [order, bank]);

  useEffect(() => {
    if (!order) {
      return;
    }
    const at = { status: order.status, confirming, early: polls - pollsFrom < POLL_LIMIT };
    const wait = nextPoll({ ...at, visible: true });
    if (wait === null) {
      return;
    }
    // Com a aba escondida na hora de conferir, o pendente espera: voltar à aba confere.
    const t = setTimeout(() => {
      if (nextPoll({ ...at, visible: document.visibilityState !== "hidden" }) !== null) {
        setPolls((n) => n + 1);
      }
    }, wait);
    return () => clearTimeout(t);
    // Sem polls na lista: o tempo conta da resposta. Contado da pergunta, uma resposta que
    // demorasse mais que ele era descartada, e a página nunca chegava em pago. O "JA PAGUEI"
    // volta a conferir porque a resposta dele troca o order.
  }, [order, confirming, misses]);

  // tap: a pessoa tocou em JA PAGUEI e espera um retorno. Voltar à aba e o fim do prazo
  // do Pix conferem sem tocar.
  const checkNow = useCallback((tap = false) => {
    askPayment.current = true;
    if (tap) {
      tapped.current = Date.now();
      setAnswer(null);
    }
    setChecking(true);
    setPollsFrom(polls + 1);
    setPolls(polls + 1);
  }, [polls]);

  // Lote 242: o que há agora dos itens de um pedido que dá para comprar de novo. Uma pergunta
  // só, com prazo: o título depende dela e não troca depois de aparecer.
  const again = order && buyAgainLines(order);
  const againKey = again ? encodeCart(again) : "";
  const [stock, setStock] = useState<Record<string, number> | null>();
  useEffect(() => {
    if (!againKey) {
      return;
    }
    let left = false;
    void fetchStock(decodeCart(againKey), AbortSignal.timeout(TAP_CHECK_MS)).then((s) => !left && setStock(s));
    return () => {
      left = true;
    };
  }, [againKey]);

  const pix = order ? pixStage(order) : { kind: "none" as const };
  // Pix no site ou pedido pendente pela página do Mercado Pago: quem paga em outro app e
  // volta à aba vê a resposta na hora, também depois das consultas rápidas.
  const waitingPay = pix.kind !== "none" || order?.status === "pending";

  useEffect(() => {
    if (!waitingPay) {
      return;
    }
    const onBack = () => {
      if (document.visibilityState === "visible") {
        checkNow();
      }
    };
    document.addEventListener("visibilitychange", onBack);
    return () => document.removeEventListener("visibilitychange", onBack);
  }, [waitingPay, checkNow]);

  // O retorno do JA PAGUEI vale para a tela em que foi dado: se a página muda, ele sai.
  const screen = `${order?.status}:${pix.kind}`;
  useEffect(() => {
    setAnswer(null);
  }, [screen]);
  const storeDown = down >= DOWN_AFTER;
  const tapCheck = () => checkNow(true);

  useEffect(() => {
    if (!order || settled.current) {
      return;
    }
    if (order.status !== "paid" && order.status !== "shipped" && order.status !== "delivered" && order.status !== "vault") {
      return;
    }
    settled.current = true;
    settle(order.id);
  }, [order, settle]);

  // G1447: a compra sai separada do settle e espera a conta responder (sim ou não), para
  // levar o `conta`, mas no máximo 1,5 s: passado o teto, sai sem `conta`, para o Purchase
  // do Pixel não ficar preso numa resposta lenta. O carrinho limpa na hora, como antes.
  useEffect(() => {
    if (!order || bought.current || !accountReady) {
      return;
    }
    if (order.status !== "paid" && order.status !== "shipped" && order.status !== "delivered" && order.status !== "vault") {
      return;
    }
    bought.current = true;
    // Lote 258 B: o pedido só do frete do "Enviar meu cofre" não é uma compra nova; os itens
    // já contaram quando foram para o cofre.
    if (order.vaultShip && order.vaultShip.length > 0) {
      return;
    }
    // Lote 159: o pedido criado depois da saída do app leva o app na compra.
    const inappOrigin = orderExitApp(order.id);
    purchaseOnce(ORDER_STORAGE_PREFIX + order.id, (sent) =>
      trackPurchase(
        order.id,
        order.lines.map((l) => ({
          slug: l.slug,
          name: l.name,
          kind: l.kind,
          meta: l.meta,
          qty: l.qty,
          unitBRL: l.unitBRL,
        })),
        order.totals.totalBRL,
        order.totals.shippingBRL,
        {
          ...sent,
          inappOrigin,
          // G1445: os códigos do pedido, na ordem da página. G1447: se há conta.
          coupon: purchaseCoupon(order.coupons),
          conta: accountParam(accountStatus),
          onGA: () => {
            sent.onGA();
            forgetOrderExit(order.id);
          },
        },
      ),
    );
  }, [order, accountStatus, accountReady]);

  if (phase === "missing") {
    return (
      <Shell title="Pedido não encontrado" eyebrow="GAME OVER">
        <p className="text-sm text-muted">
          Esse link não corresponde a nenhum pedido. Se você acabou de pagar, fale
          com a gente no WhatsApp e mande o comprovante.
        </p>
        {/* Lote 266 (G814): pode ser link, porque esta tela não tem o número do pedido. */}
        <Actions primary={{ href: "/", label: "VOLTAR PARA A LOJA" }}>
          <WhatsAppLink
            href={NOT_FOUND_WHATSAPP_URL}
            origin="pedido_nao_encontrado"
            className={`${TEXT_LINK} text-brand-soft`}
          >
            Falar no WhatsApp
          </WhatsAppLink>
        </Actions>
      </Shell>
    );
  }

  if (phase === "unreachable") {
    return (
      <Shell title="Não conseguimos abrir seu pedido" eyebrow="SEM RESPOSTA DA LOJA" role="alert">
        <p className="text-sm text-[#c9c9d1]">
          <strong className="text-white">Se você já pagou, não pague de novo.</strong> Guarde este endereço e tente
          abrir a página outra vez em instantes.
        </p>
        <div className="mt-6 flex flex-col items-start gap-2">
          <button
            type="button"
            onClick={() => {
              setPhase("loading");
              setOpening((o) => ({ round: o.round + 1, left: RETRIES }));
            }}
            className={`${BUTTON} min-h-12`}
          >
            TENTAR DE NOVO
          </button>
          <WhatsAppLink href={STORE_WHATSAPP_URL} origin="pedido" className={`${TEXT_LINK} text-brand-soft`}>
            Falar no WhatsApp
          </WhatsAppLink>
        </div>
      </Shell>
    );
  }

  if (phase === "loading" || !order) {
    return <Loading />;
  }

  const number = `#${order.number}`;
  const retry = retryAction(order);
  const openRetry = (form: CardForm) => {
    setRetryCard(form);
    window.scrollTo(0, 0);
  };

  // O cartão do site confere o estoque antes de cobrar: se o item foi vendido no meio, ele
  // avisa e não cobra. Pagando, ele mesmo reabre esta página.
  if (retryCard) {
    return (
      <Container narrow className="pb-16 pt-9">
        <CardPaymentPanel
          orderId={order.id}
          number={order.number}
          form={retryCard}
          email=""
          initPoint={order.initPoint ?? ""}
          afterRefusal
          onPix={() => {
            forgetRecentOrder(order.id);
            router.push("/checkout");
          }}
        />
      </Container>
    );
  }

  // Sem botão de reabrir o banco nem de pagar: ver lib/bank-challenge.ts.
  if (bank) {
    return (
      <Shell
        title={bank.confirmed ? "Ainda não recebemos a resposta do banco" : "Seu banco está esperando a sua confirmação"}
        eyebrow={pixelText(`PEDIDO ${number} · CARTÃO`)}
      >
        <p
          role="status"
          className="rounded-[10px] bg-brand-soft px-4 py-3 text-[15px] font-semibold leading-snug text-outline"
        >
          {bank.confirmed
            ? "Se você já confirmou, espere um pouco: esta página atualiza sozinha."
            : "Se o banco mandou uma mensagem ou um aviso no app, confirme por lá."}{" "}
          <strong>Não pague de novo.</strong>
        </p>
        <OrderLines order={order} />
        <TalkButton number={order.number} kind="banco" origin="pedido_banco" />
      </Shell>
    );
  }

  if (confirming) {
    const closed = order.status === "expired" || order.status === "cancelled";
    return (
      <Shell title="Estamos confirmando o seu pagamento" eyebrow={pixelText(`PEDIDO ${number} · CONFIRMANDO`)}>
        <p className="rounded-[10px] bg-brand-soft px-4 py-3 text-[15px] font-semibold leading-snug text-outline">
          {order.cardReview
            ? "O Mercado Pago está analisando o pagamento."
            : "O cartão foi enviado, mas ainda não recebemos a resposta do Mercado Pago."}{" "}
          {closed ? (
            <>
              O prazo deste pedido acabou.{" "}
              <strong>Não pague de novo nem faça outro pedido:</strong> fale com a gente.
            </>
          ) : (
            <>
              <strong>Não pague de novo:</strong> esta página atualiza sozinha.
            </>
          )}
        </p>
        {storeDown && <StoreDown />}
        {!closed && polls >= POLL_LIMIT && (
          <p className="mt-3 text-sm text-brand">
            Está demorando mais que o normal. Fale com a gente antes de tentar outro pagamento.
          </p>
        )}
        <OrderLines order={order} />
        <TalkButton number={order.number} kind="analise" origin="pedido_analise" />
      </Shell>
    );
  }

  if (pix.kind === "pay") {
    return (
      <Shell title="Pague com Pix" eyebrow={pixelText(`PEDIDO ${number} · AGUARDANDO O PIX`)}>
        <PixPanel
          pix={pix}
          totalCents={cents(order.totals.totalBRL)}
          deadline={deadline}
          expiresAt={order.expiresAt}
          onTimeUp={checkNow}
        />
        <AlreadyPaid number={order.number} checking={checking} answer={answer} down={storeDown} onClick={tapCheck} />
        <OrderLines order={order} />
      </Shell>
    );
  }

  // Lote 172: trocado por um pedido novo do mesmo comprador. Sem link para o #N (quem tem
  // só o link deste abriria o outro) e sem chamar a fazer outro pedido nem ao carrinho.
  const newer = supersededNumber(order);
  if (again && stock === undefined) {
    return <Loading />;
  }

  if (again) {
    const view = buyAgainView(order, again, stock ?? null);
    const pixOver = pix.kind === "over";
    const label = pixOver ? "PIX VENCIDO" : order.status === "failed" ? "TRY AGAIN" : "PRAZO ENCERRADO";
    return (
      <Shell title={view.title} eyebrow={pixelText(`PEDIDO ${number} · ${label}`)}>
        <p className="text-sm text-[#c9c9d1]">{view.text}</p>
        {pixOver && <p className="mt-2 text-sm font-bold text-white">Não pague com o código Pix antigo.</p>}
        {view.missing && (
          <p role="status" className="mt-3 rounded-[8px] border-[3px] border-brand px-3 py-2 text-sm text-white">
            {view.missing}
          </p>
        )}
        <div className="mt-5">
          {view.soldOut ? (
            <button
              type="button"
              onClick={() => {
                trackWhatsAppContact("pedido_esgotado");
                openOrderWhatsApp(order.number);
              }}
              className={AGAIN_BUTTON}
            >
              FALAR NO WHATSAPP
            </button>
          ) : (
            // Link comum: o do Next buscaria o endereço antes do toque, e ele grava o carrinho.
            <a href={cartLink("", view.cart)} rel="nofollow" className={AGAIN_BUTTON}>
              COMPRAR DE NOVO
            </a>
          )}
        </div>
        {pixOver && (
          <AlreadyPaid
            number={order.number}
            checking={checking}
            answer={answer}
            down={storeDown}
            onClick={tapCheck}
            over={order.status === "expired" ? { action: view.soldOut ? null : "COMPRAR DE NOVO" } : undefined}
          />
        )}
        <AgainLines lines={view.lines} />
      </Shell>
    );
  }

  if (pix.kind === "over" && newer) {
    return (
      <Shell title="Este Pix não vale mais" eyebrow={pixelText(`PEDIDO ${number} · TROCADO PELO #${newer}`)}>
        <p className="text-sm text-[#c9c9d1]">
          {supersededLine(newer)} <strong className="text-white">Não pague o Pix deste pedido.</strong>
        </p>
        <AlreadyPaid number={order.number} checking={checking} answer={answer} down={storeDown} onClick={tapCheck} />
      </Shell>
    );
  }

  if (pix.kind === "over") {
    return (
      <Shell title="Este Pix não vale mais" eyebrow={pixelText(`PEDIDO ${number} · ${order.status === "cancelled" ? "CANCELADO" : "PIX VENCIDO"}`)}>
        <p className="text-sm text-[#c9c9d1]">
          {order.status === "cancelled"
            ? "Este pedido foi cancelado. Se você fez outro pedido depois, pague só o Pix dele. Não pague com o código deste."
            : "O prazo de 2 horas acabou e os itens voltaram para a loja. Não pague com o código antigo: faça um pedido novo."}
        </p>
        {/* G1323: no celular o FAZER PEDIDO NOVO ocupa a linha toda, como o JA PAGUEI embaixo. */}
        <Actions primary={{ href: "/carrinho", label: "FAZER PEDIDO NOVO" }} wide />
        <AlreadyPaid
          number={order.number}
          checking={checking}
          answer={answer}
          down={storeDown}
          onClick={tapCheck}
          over={order.status === "cancelled" ? undefined : { action: "FAZER PEDIDO NOVO" }}
        />
      </Shell>
    );
  }

  switch (order.status) {
    case "paid":
    case "shipped":
    case "delivered": {
      const situation = orderSituation({ ...order, status: order.status });
      return (
        <Shell
          title={situation.title}
          eyebrow={pixelText(`PEDIDO ${number} · ${situation.eyebrow}`)}
          tone="win"
        >
          <SituationText parts={situation.text} number={order.number} />
          {order.vaultShip && order.vaultShip.length > 0 && <VaultShipNote numbers={order.vaultShip} />}
          {!situation.sent && <PreorderNote order={order} />}
          {!situation.sent && isPickup(order.shipping.serviceID) && <PickupBox order={order} />}
          {situation.trackingCode && <TrackingBox code={situation.trackingCode} />}
          <ReviewBox order={order} />
          <OrderLines order={order} sent={situation.sent} />
          {talkButtonFits(order, situation) && <TalkButton number={order.number} kind="pedido" origin="pedido" />}
          <Actions primary={{ href: "/singles", label: "CONTINUAR COMPRANDO" }} />
        </Shell>
      );
    }
    case "vault": {
      // Lote 258 B: pago e guardado na loja. Depois do envio do cofre, o pedido continua
      // "vault" até a entrega, e o vaultShipOrder diz em que envio ele saiu.
      const kept = !order.vaultShipOrder;
      const ate = cofreData(order.vaultUntil);
      return (
        <Shell
          title={kept ? "Guardado no seu cofre!" : "Saiu do seu cofre"}
          eyebrow={pixelText(`PEDIDO ${number} · ${kept ? "NO COFRE" : "ENVIO DO COFRE"}`)}
          tone="win"
        >
          <p className="text-sm text-[#c9c9d1]">
            {kept ? (
              <>
                Pagamento aprovado. {cofreAteTexto(ate)}. Quando quiser, envie tudo junto pela sua conta, em{" "}
                <strong className="text-white">Meu cofre</strong>, com um frete só.
              </>
            ) : order.vaultShipOrder === order.number ? (
              "Este pedido saiu do cofre e vai no envio que você pediu."
            ) : (
              `Este pedido saiu do cofre e vai junto com o pedido #${order.vaultShipOrder}.`
            )}
          </p>
          <OrderLines order={order} />
          <Actions
            primary={kept ? { href: "/conta/cofre", label: "VER MEU COFRE" } : { href: "/conta/pedidos", label: "MEUS PEDIDOS" }}
            secondary={{ href: "/singles", label: "continuar comprando" }}
          />
        </Shell>
      );
    }
    case "pending": {
      // Depois das consultas rápidas, a página só confere de 15 em 15 s com a aba à vista:
      // o texto deixa de prometer, e o JA PAGUEI confere na hora.
      const late = polls >= POLL_LIMIT;
      return (
        <Shell title="Aguardando o pagamento" eyebrow={pixelText(`PEDIDO ${number} · PENDENTE`)}>
          <p className="text-sm text-[#c9c9d1]">
            {pendingText(order.paymentMethod, { late, canPay: Boolean(order.initPoint) })}
          </p>
          {/* Com o JA PAGUEI (depois do limite), o aviso fica em cima dele. */}
          {storeDown && !late && <StoreDown />}
          {late && (
            <p className="mt-3 text-sm text-brand">
              Está demorando mais que o normal. Se o pagamento foi feito, ele vai
              confirmar e avisamos por e-mail e WhatsApp.
            </p>
          )}
          <OrderLines order={order} />
          <Actions
            primary={order.initPoint ? { href: order.initPoint, label: "VOLTAR AO PAGAMENTO", external: true } : undefined}
            secondary={{ href: "/carrinho", label: "ver carrinho" }}
          />
          {late && <AlreadyPaid number={order.number} checking={checking} answer={answer} down={storeDown} onClick={tapCheck} />}
        </Shell>
      );
    }
    case "failed":
      return (
        <Shell title="O pagamento não foi aprovado" eyebrow={pixelText(`PEDIDO ${number} · TRY AGAIN`)}>
          <p className="text-sm text-[#c9c9d1]">{refusedText(order)}</p>
          <OrderLines order={order} />
          {/* Quem desiste do cartão acha o carrinho aqui, sem procurar no topo. Recusa no
              site: tentar de novo só pelo cartão do site, que confere o estoque; a página
              do Mercado Pago cobraria sem conferir (lote 121). */}
          <Actions
            primary={
              retry.kind === "site"
                ? { label: "TENTAR DE NOVO", onClick: () => openRetry(retry.form) }
                : retry.kind === "page"
                  ? { href: retry.href, label: "TENTAR DE NOVO", external: true }
                  : { href: "/carrinho", label: "VOLTAR AO CARRINHO" }
            }
            secondary={retry.kind === "cart" ? undefined : { href: "/carrinho", label: "VOLTAR AO CARRINHO", button: true }}
          />
        </Shell>
      );
    case "expired":
    case "cancelled":
      if (order.status === "cancelled" && order.replacedBy) {
        return (
          <Shell title="Este pedido foi cancelado" eyebrow={pixelText(`PEDIDO ${number} · CANCELADO`)}>
            <p className="text-sm text-[#c9c9d1]">
              O pedido #{order.replacedBy}, feito antes, foi pago. Este pedido não vale mais:{" "}
              <strong className="text-white">não pague este pedido nem o Pix dele.</strong>
            </p>
            <Actions primary={{ href: "/", label: "VOLTAR À LOJA" }} />
          </Shell>
        );
      }
      if (newer) {
        return (
          <Shell title="Este pedido foi trocado" eyebrow={pixelText(`PEDIDO ${number} · TROCADO PELO #${newer}`)}>
            <p className="text-sm text-[#c9c9d1]">
              {supersededLine(newer)}{" "}
              <strong className="text-white">Não pague este pedido, nem pela página do Mercado Pago.</strong>
            </p>
            <Actions primary={{ href: "/", label: "VOLTAR À LOJA" }} />
          </Shell>
        );
      }
      // Cancelado sem o número do pedido novo (antes do lote 172, ou cancelado pela loja):
      // não venceu, então não diz "expirado". "Pedido expirado" fica só para expired.
      if (order.status === "cancelled") {
        return (
          <Shell title="Este pedido foi cancelado" eyebrow={pixelText(`PEDIDO ${number} · CANCELADO`)}>
            <p className="text-sm text-[#c9c9d1]">
              Este pedido não vale mais. Se você fez outro pedido depois, pague só ele.
            </p>
            <Actions primary={{ href: "/carrinho", label: "VOLTAR AO CARRINHO" }} />
          </Shell>
        );
      }
      return (
        <Shell title="Pedido expirado" eyebrow={pixelText(`PEDIDO ${number} · TIME OUT`)}>
          <p className="text-sm text-[#c9c9d1]">
            A reserva de 2 horas acabou e os itens voltaram para a loja. Monte
            o carrinho de novo para fazer um novo pedido.
          </p>
          <Actions primary={{ href: "/carrinho", label: "VOLTAR AO CARRINHO" }} />
        </Shell>
      );
    case "refunded":
      return (
        // Também é posto à mão pela loja, por troca ou por parte do pedido: a tela não diz
        // que o valor voltou nem que o pedido foi cancelado.
        <Shell title="Pedido encerrado" eyebrow={`PEDIDO ${number} ENCERRADO`}>
          <p className="text-sm text-[#c9c9d1]">
            Se algum valor ainda não voltou para você, fale com a gente pelo WhatsApp.
          </p>
          <div className="mt-6 flex flex-col items-start gap-2">
            <button
              type="button"
              onClick={() => {
                trackWhatsAppContact("pedido_encerrado");
                openOrderWhatsApp(order.number);
              }}
              className={`${BUTTON} min-h-12`}
            >
              FALAR NO WHATSAPP
            </button>
            <Link href="/" className={`${TEXT_LINK} text-[#c9c9d1]`}>
              Voltar para a loja
            </Link>
          </div>
          <OrderLines order={order} closed />
        </Shell>
      );
    case "oversold":
      return (
        <Shell title="Estamos conferindo seu pedido" eyebrow={pixelText(`PEDIDO ${number}`)}>
          <p className="text-sm text-[#c9c9d1]">
            Recebemos seu pagamento, mas precisamos confirmar o estoque à mão.
            Entramos em contato pelo WhatsApp em breve; se faltar algum item, o
            valor é estornado pelo mesmo meio de pagamento.
          </p>
          <OrderLines order={order} />
          <Actions primary={{ href: "/", label: "VOLTAR PARA A LOJA" }} />
        </Shell>
      );
  }
}

const BUTTON =
  "arcade-press sticker inline-block rounded-[10px] bg-brand px-5 py-3 font-pixel text-[10px] text-white [--sh:5px]";
/** G1323: largura toda no celular e 218 px em 1440. min-w-min: com zoom 200%, o botão nunca fica
 *  mais estreito que a palavra mais longa, e o texto fica dentro, como na main (re-ACEITE-690). */
const AGAIN_BUTTON = `${BUTTON} min-h-12 w-full min-w-min text-center sm:w-auto`;
const SECOND_BUTTON =
  "arcade-press sticker inline-block rounded-[10px] bg-outline px-5 py-3 font-pixel text-[10px] text-white [--sh:5px]";
const TEXT_LINK = "inline-flex min-h-11 items-center text-sm underline underline-offset-4";
/** G814: a frase de quem pagou e o link do pedido não abre. Não tem número de pedido. */
const NOT_FOUND_WHATSAPP_URL = whatsappURL("Olá! Paguei um pedido no site e o link dele não abre. Vou mandar o comprovante.");

function Shell({
  title,
  eyebrow,
  tone = "neutral",
  role,
  children,
}: {
  title: string;
  eyebrow: string;
  tone?: "neutral" | "win";
  role?: "alert";
  children: React.ReactNode;
}) {
  // G1350 (design.md "G1350"): abaixo de 260 px de CSS (zoom alto num celular) a margem e o card
  // cedem espaço ao botão JA PAGUEI. Em 320 px ou mais de CSS nada muda.
  return (
    <Container narrow className="py-12 max-sm:py-6 max-[259px]:px-2">
      <div
        role={role}
        className={`sticker sticker-5 mx-auto max-w-2xl rounded-[18px] p-6 sm:p-9 max-[259px]:px-3 ${
          tone === "win" ? "border-brand bg-outline" : "bg-surface"
        }`}
        style={{ ["--sh" as string]: "8px" }}
      >
        <div className="font-pixel text-[9px] text-brand">{eyebrow}</div>
        <h1 className="mt-3 font-display text-3xl font-bold leading-tight text-white sm:text-[40px]">
          {title}
        </h1>
        <div className="mt-4">{children}</div>
      </div>
    </Container>
  );
}

function Loading() {
  return (
    <Shell title="Conferindo seu pedido" eyebrow="LOADING">
      <p className="font-pixel text-[9px] text-brand-soft animate-blink">
        AGUARDE...
      </p>
    </Shell>
  );
}

function StoreDown() {
  return (
    <p role="status" className="mt-3 text-sm text-brand">
      {STORE_DOWN}
    </p>
  );
}

function AlreadyPaid({
  number,
  checking,
  answer,
  down,
  onClick,
  over,
}: {
  number: number;
  checking: boolean;
  answer: CheckAnswer;
  /** A loja não responde: o aviso fica logo acima do botão. */
  down: boolean;
  onClick: () => void;
  /**
   * G1324: o Pix venceu (não trocado nem cancelado). A resposta "waiting" vira o texto do
   * Pix vencido. action é o botão de compra que está acima do JA PAGUEI, ou nulo no esgotado.
   */
  over?: { action: OverAction };
}) {
  const overText = over && answer === "waiting" ? over : null;
  return (
    <div className="mt-5">
      {down && (
        <p role="status" className="mb-3 text-sm text-brand">
          {STORE_DOWN}
        </p>
      )}
      <button
        type="button"
        onClick={onClick}
        disabled={checking}
        // G1350: só abaixo de 260 px (zoom alto) o botão cresce com o texto (min-w-min) e perde margem.
        className="arcade-press sticker min-h-[48px] w-full rounded-[10px] bg-royal px-5 font-pixel text-[10px] text-white disabled:cursor-wait disabled:opacity-60 max-[259px]:min-w-min max-[259px]:px-2 sm:w-auto [--sh:4px]"
      >
        {checking ? "CONFERINDO..." : "JA PAGUEI, ATUALIZAR"}
      </button>
      {/* G1324: a mesma área viva nos dois textos, para o leitor de tela ler a resposta nova. */}
      <div aria-live="polite" className={`mt-3 text-[13px] text-muted${overText ? " leading-[1.5]" : ""}`}>
        {overText ? (
          <>
            <p className="font-bold text-white">{CHECK_HELP_OVER.title}</p>
            <p className="mt-1">{CHECK_HELP_OVER.paid}</p>
            <TalkButton
              number={number}
              kind="paguei"
              origin="pedido_paguei"
              className="mt-1 inline-flex min-h-11 cursor-pointer items-center text-left text-sm font-bold text-white underline underline-offset-4"
            >
              {CHECK_HELP_OVER.talk}
            </TalkButton>
            <p className="mt-2">{overRefusedText(overText.action)}</p>
          </>
        ) : (
          <p>
            {CHECK_HELP[answer ?? "none"]}
            <TalkButton
              number={number}
              kind="paguei"
              origin="pedido_paguei"
              className="cursor-pointer font-bold text-white underline underline-offset-4"
            >
              {/* G1322: com letra grande o ponto não desce sozinho: fica preso a "WhatsApp" (nowrap),
                  sem o sublinhado (inline-block) e com a cor e o peso da frase, como antes. */}
              fale com a gente no{" "}
              <span className="whitespace-nowrap">
                WhatsApp<span aria-hidden className="inline-block font-normal text-muted">.</span>
              </span>
            </TalkButton>
          </p>
        )}
      </div>
    </div>
  );
}

const TALK_BUTTON = "mt-4 inline-flex cursor-pointer min-h-11 items-center text-sm font-bold text-white underline underline-offset-4";

/**
 * Lote 266 (G815, G710): o WhatsApp com o número do pedido e a frase pronta. É botão, nunca
 * link: o GA4 grava o endereço de todo link de fora, e o número iria junto. A origem da
 * medição não leva o número.
 */
function TalkButton({
  number,
  kind,
  origin,
  className = TALK_BUTTON,
  children = "Falar deste pedido no WhatsApp",
}: {
  number: number;
  kind: OrderMessageKind;
  origin: string;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={() => {
        trackWhatsAppContact(origin);
        openOrderMessage(number, kind);
      }}
      className={className}
    >
      {children}
    </button>
  );
}

/** O WhatsApp da frase (entregue, retirado, retirada a combinar) fala deste pedido (G710). */
function SituationText({ parts, number }: { parts: TextPart[]; number: number }) {
  return (
    <p className="text-sm text-[#c9c9d1]">
      {parts.map((part, i) => {
        if (typeof part === "string") {
          return part;
        }
        return "strong" in part ? (
          <strong key={i} className="text-white">
            {part.strong}
          </strong>
        ) : (
          <TalkButton
            key={i}
            number={number}
            kind="pedido"
            origin="pedido"
            className="cursor-pointer font-bold text-white underline underline-offset-4"
          >
            {part.whatsapp}
          </TalkButton>
        );
      })}
    </p>
  );
}

function TrackingBox({ code }: { code: string }) {
  return (
    <div className="sticker mt-4 rounded-[10px] bg-brand-soft p-4 text-outline [--sh:3px] sm:max-w-[360px]">
      <span className="block text-[12px] leading-4 font-bold">Código de rastreio</span>
      <span className="mt-1 block font-body text-[20px] leading-[26px] font-bold select-all [overflow-wrap:anywhere]">
        {code}
      </span>
      {correiosTrackingURL(code) && (
        <>
          <button
            type="button"
            onClick={() => openCorreiosTracking(code)}
            aria-describedby="rastreio-ajuda"
            className="mt-3 flex min-h-11 w-full cursor-pointer items-center justify-center rounded-[10px] bg-outline px-3 font-pixel text-[9px] text-white"
          >
            RASTREAR ENTREGA
          </button>
          <p id="rastreio-ajuda" className="mt-2 text-[12px] leading-4">
            Abre o site dos Correios com o código preenchido. Lá, toque em Consultar.
          </p>
        </>
      )}
      <CopyButton
        text={plainCode(code)}
        label="COPIAR CODIGO"
        className="mt-3 block h-11 w-full rounded-[10px] bg-white px-3 [--sh:3px]"
      />
    </div>
  );
}

// Retirada paga e ainda não feita: aonde ir, quando, e o aviso à loja. Com item de
// pré-venda não há o que buscar ainda: o aviso sai, e o WhatsApp fica na frase de cima.
function PickupBox({ order }: { order: PublicOrder }) {
  const ready = orderNote(order.lines, false) === null;
  const button = "flex min-h-11 w-full items-center justify-center rounded-[10px] px-3 font-pixel text-[9px]";
  return (
    <section aria-labelledby="onde-retirar" className="sticker mt-4 rounded-[10px] bg-brand-soft p-4 text-outline [--sh:3px]">
      <div className="sm:flex sm:items-start sm:justify-between sm:gap-6">
        <div>
          <h2 id="onde-retirar" className="text-[12px] leading-4 font-bold">
            Onde retirar
          </h2>
          <p className="mt-1 text-[18px] leading-6 font-bold">{STORE.street}</p>
          <p className="mt-0.5 text-sm leading-5">
            {STORE.building}, {STORE.district}
            <br />
            {STORE.city} - {STORE.state}, CEP {STORE.cep}
          </p>
        </div>
        <dl className="mt-3 text-sm leading-5 sm:mt-5">
          {STORE_HOURS.map((h) => (
            <div key={h.label} className="flex gap-2">
              <dt className="w-32 shrink-0">{h.label}</dt>
              <dd className="font-bold">{openRange(h)}</dd>
            </div>
          ))}
        </dl>
      </div>
      <ChristmasClosedNote className="mt-3 text-sm leading-5 font-bold" />
      <div className={`mt-3.5 grid items-start gap-3 ${ready ? "sm:grid-cols-2" : ""}`}>
        {ready && (
          <div>
            <button
              type="button"
              onClick={() => {
                trackWhatsAppContact("pedido_retirada");
                openPickupWhatsApp(order.number);
              }}
              aria-describedby="retirada-ajuda"
              className={`${button} cursor-pointer bg-outline text-white`}
            >
              AVISAR QUE VOU BUSCAR
            </button>
            <p id="retirada-ajuda" className="mt-2 text-[12px] leading-4">
              Abre o WhatsApp com o número do pedido já escrito.
            </p>
          </div>
        )}
        <TrackedLink
          href={STORE_MAPS_URL}
          track={{ kind: "directions", origin: "pedido" }}
          className={`${button} arcade-press sticker bg-white text-outline [--sh:3px]`}
        >
          COMO CHEGAR
        </TrackedLink>
      </div>
    </section>
  );
}

function PreorderNote({ order }: { order: PublicOrder }) {
  const note = orderNote(order.lines, false);
  if (!note) {
    return null;
  }
  return (
    <p className="mt-3 rounded-[8px] border-[3px] border-brand px-3 py-2 text-sm text-white">
      {note}
    </p>
  );
}

function OrderLines({
  order,
  sent = false,
  closed = false,
}: {
  order: PublicOrder;
  sent?: boolean;
  /** Encerrado: sem a data de envio da pré-venda. */
  closed?: boolean;
}) {
  const [viewing, setViewing] = useState<string | null>(null);
  return (
    <div className="mt-5 border-t-[3px] border-brand pt-4">
      {viewing && <ArtViewer src={viewing} onClose={() => setViewing(null)} />}
      {/* G1364: com letra grande ou zoom (lista abaixo de 15em), a arte vai para cima do nome, do
          mesmo tamanho. 15em (210 px), e não 12em: com o padding menor da G1350B, a 360 com zoom
          150% a lista tem 190 px. Com letra 100% a lista tem 222 px ou mais e nada muda. */}
      <ul className="@container space-y-3 text-sm">
        {order.lines.map((l, i) => (
          <li key={`${l.name}-${i}`} className="flex items-center gap-4 @max-[15em]:flex-col @max-[15em]:items-start">
            <LineArt
              src={l.imageURL}
              alt={l.name}
              onOpen={() => {
                trackViewOrderArt(l.name);
                setViewing(l.imageURL ?? null);
              }}
            />
            {/* No celular, o preço fica embaixo do nome: lado a lado, os dois se cruzam. */}
            <div className="min-w-0 flex-1 sm:flex sm:items-center sm:justify-between sm:gap-3">
              <div className="min-w-0">
                <span className="block font-display text-base font-bold leading-tight text-white [overflow-wrap:anywhere] sm:text-lg">
                  {l.qty}× {l.name}
                </span>
                {l.meta && <span className="block text-xs text-muted">{l.meta}</span>}
                {l.shipsFrom && !closed && (
                  <span className="block text-xs font-bold text-brand">
                    {orderLine({ ...l, shipsFrom: l.shipsFrom }, sent)}
                  </span>
                )}
              </div>
              <span className="mt-2 block shrink-0 font-pixel text-[10px] text-white sm:mt-0">
                {brl(cents(l.unitBRL * l.qty))}
              </span>
            </div>
          </li>
        ))}
      </ul>
      <dl className="mt-4 space-y-2 text-sm">
        <div className="flex justify-between text-[#c9c9d1]">
          <dt>
            {isPickup(order.shipping.serviceID)
              ? "Retirada na loja"
              : isJoin(order.shipping.serviceID)
                ? `Junto com o ${order.shipping.company}`
                : isVault(order.shipping.serviceID)
                  ? cofreAteTexto(cofreData(order.vaultUntil))
                  : `Frete · ${serviceLabel(order.shipping.company, order.shipping.serviceName)}`}
          </dt>
          <dd className="shrink-0">
            {isVault(order.shipping.serviceID)
              ? "frete depois"
              : order.totals.shippingBRL === 0
                ? "Grátis"
                : brl(cents(order.totals.shippingBRL))}
          </dd>
        </div>
        {order.totals.discountBRL > 0 && (
          <div className="flex justify-between text-[#c9c9d1]">
            <dt className="truncate">
              Cupom{order.coupons && order.coupons.length > 1 ? "s" : ""}
              {order.coupons && order.coupons.length > 0 ? ` · ${order.coupons.map((c) => c.code).join(", ")}` : ""}
            </dt>
            <dd className="shrink-0 text-brand-soft">−{brl(cents(order.totals.discountBRL))}</dd>
          </div>
        )}
        {/* G1366: com letra 200% a 320, "R$ 341,80" não cabe ao lado do TOTAL e desce. Sem nowrap: nem sozinho ele cabe. */}
        <div className="flex flex-wrap justify-between gap-x-3">
          <dt className="font-pixel text-[10px] text-white">TOTAL</dt>
          <dd className="font-pixel text-[14px] text-brand">{brl(cents(order.totals.totalBRL))}</dd>
        </div>
      </dl>
    </div>
  );
}

/** O pedido só do frete do "Enviar meu cofre": quais pedidos guardados ele leva. */
function VaultShipNote({ numbers }: { numbers: number[] }) {
  return (
    <p className="mt-3 text-sm text-[#c9c9d1]">
      Este é o frete do envio do seu cofre, com {numbers.length === 1 ? "o pedido" : "os pedidos"}{" "}
      {numbers.map((n) => `#${n}`).join(", ")}.
    </p>
  );
}

// Comprar de novo (lote 242): os itens do pedido, sem o preço antigo, que pareceria valer agora.
function AgainLines({ lines }: { lines: AgainLine[] }) {
  const [viewing, setViewing] = useState<string | null>(null);
  return (
    <div className="mt-5 border-t-[3px] border-brand pt-4">
      {viewing && <ArtViewer src={viewing} onClose={() => setViewing(null)} />}
      <ul className="space-y-3 text-sm">
        {lines.map((l) => (
          <li key={l.sku} className="flex items-center gap-3 sm:gap-4">
            <div className={l.take === 0 ? "opacity-60" : undefined}>
              <LineArt
                small
                src={l.imageURL}
                alt={l.name}
                onOpen={() => {
                  trackViewOrderArt(l.name);
                  setViewing(l.imageURL ?? null);
                }}
              />
            </div>
            <div className="min-w-0 flex-1">
              <span
                className={`block font-display text-[15px] font-bold leading-tight [overflow-wrap:anywhere] sm:text-lg ${l.take === 0 ? "text-muted" : "text-white"}`}
              >
                {l.take > 0 && `${l.take}× `}
                {l.name}
              </span>
              {l.meta && !l.note && <span className="block text-xs text-muted">{l.meta}</span>}
              {(l.note || l.shipsFrom) && (
                <span className="block text-xs font-bold text-brand">
                  {l.note ?? orderLine({ ...l, shipsFrom: l.shipsFrom ?? "" }, false)}
                </span>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function LineArt({
  src,
  alt,
  onOpen,
  small = false,
}: {
  src?: string;
  alt: string;
  onOpen: () => void;
  /** Menor no celular (lote 242). */
  small?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const size = small ? "h-[67px] w-12 sm:h-32 sm:w-[92px]" : "h-32 w-[92px]";
  if (!src || failed) {
    return (
      <span className={`art-stripes-90 block ${size} shrink-0 rounded-[8px] border-[3px] border-outline bg-royal`} aria-hidden />
    );
  }
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Ver ${alt} em tamanho grande`}
      className="arcade-press sticker block shrink-0 overflow-hidden rounded-[8px] bg-royal [--sh:3px]"
    >
      <img
        src={src}
        alt={alt}
        width={92}
        height={128}
        loading="lazy"
        onError={() => setFailed(true)}
        className={`${size} object-cover`}
      />
    </button>
  );
}

function Actions({
  primary,
  secondary,
  children,
  wide = false,
}: {
  /** onClick: um botão que fica nesta página, em vez de um link. */
  primary?: { href: string; label: string; external?: boolean } | { label: string; onClick: () => void };
  /** button: um segundo botão, mais discreto que o primeiro, em vez do link. */
  secondary?: { href: string; label: string; button?: boolean };
  /** Mais uma ação na mesma linha, depois das outras (G814). */
  children?: React.ReactNode;
  /** G1323: o botão principal na largura toda no celular, texto no meio (AGAIN_BUTTON). */
  wide?: boolean;
}) {
  const main = wide ? AGAIN_BUTTON : BUTTON;
  return (
    <div className="mt-6 flex flex-wrap items-center gap-4">
      {primary &&
        ("onClick" in primary ? (
          <button type="button" onClick={primary.onClick} className={main}>
            {primary.label}
          </button>
        ) : primary.external ? (
          <a href={primary.href} className={main}>
            {primary.label}
          </a>
        ) : (
          <Link href={primary.href} className={main}>
            {primary.label}
          </Link>
        ))}
      {secondary && (
        <Link
          href={secondary.href}
          className={secondary.button ? SECOND_BUTTON : "text-xs text-muted underline-offset-4 hover:text-brand-soft hover:underline"}
        >
          {secondary.label}
        </Link>
      )}
      {children}
    </div>
  );
}
