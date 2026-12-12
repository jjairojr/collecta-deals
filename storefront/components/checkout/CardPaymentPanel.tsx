"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import TrustBlock from "@/components/cart/TrustBlock";
import WhatsAppLink from "@/components/chrome/WhatsAppLink";
import { brl } from "@/lib/format";
import {
  MP_SDK,
  brokenFormText,
  brickBroke,
  cardOutcome,
  cardPayBody,
  binChanged,
  challengeDone,
  offersPix,
  unknownCard,
  type BrickError,
  type BrickFormData,
  type CardForm,
  type CardPayReply,
} from "@/lib/card-in-site";
import { markChallengeConfirmed, rememberChallenge } from "@/lib/bank-challenge";
import { clearCardSent, markCardSent } from "@/lib/card-sent";
import { markCartOrderHeld } from "@/lib/cart-order";
import { CARD_BRICK_VISUAL } from "@/lib/card-brick-visual";
import { deviceID } from "@/lib/mercadopago-device";
import { SEM_JUROS } from "@/lib/payment";
import { STORE_WHATSAPP_URL } from "@/lib/store";

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    MercadoPago?: any;
  }
}

const CONTAINER = "collecta-card-brick";
const LOAD_TIMEOUT_MS = 15000;

const CARD = "sticker scroll-mt-4 rounded-[14px] bg-surface p-5 sm:p-6 [--sh:5px]";
const EYEBROW = "font-pixel text-[9px] text-brand";
const TITLE = "mt-2 font-display text-[28px] font-bold leading-tight text-white";
const NOTICE = "mt-4 rounded-[10px] bg-brand-soft px-4 py-3 text-[15px] font-semibold leading-snug text-outline";
const BUTTON =
  "arcade-press sticker mt-4 flex min-h-[52px] w-full items-center justify-center rounded-[10px] bg-brand px-4 py-2 text-center font-pixel text-[11px] text-white [--sh:3px]";

function loadSDK(): Promise<void> {
  if (window.MercadoPago) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    let script = document.querySelector<HTMLScriptElement>(`script[src="${MP_SDK}"]`);
    if (!script) {
      script = document.createElement("script");
      script.src = MP_SDK;
      script.async = true;
      document.head.appendChild(script);
    }
    const timer = window.setTimeout(() => reject(new Error("timeout")), LOAD_TIMEOUT_MS);
    script.addEventListener("load", () => {
      window.clearTimeout(timer);
      resolve();
    });
    script.addEventListener("error", () => {
      window.clearTimeout(timer);
      reject(new Error("sdk"));
    });
  });
}

/**
 * Formulário do cartão do Mercado Pago dentro do site, depois que o pedido foi
 * criado. O cartão vira token no próprio formulário (os campos são do Mercado
 * Pago); o site só manda o token ao servidor. O link da página do Mercado Pago
 * fica à mão, como reserva, menos com um envio em andamento ou sem resposta (ali
 * ele cobraria de novo) e depois de uma recusa ou de cinco tentativas, quando a
 * saída é o carrinho. Depois de uma recusa certa, PAGAR NO PIX volta ao checkout,
 * com tudo ainda preenchido na memória da tela.
 */
export default function CardPaymentPanel({
  orderId,
  number,
  form,
  email,
  initPoint,
  onPix,
  afterRefusal = false,
}: {
  orderId: string;
  number: number;
  form: CardForm;
  email: string;
  initPoint: string;
  /** Volta à etapa do pagamento com o Pix marcado. */
  onPix: () => void;
  /** Aberto de novo na página do pedido depois de uma recusa no site: a reserva já foi solta. */
  afterRefusal?: boolean;
}) {
  const [round, setRound] = useState(0);
  const [ready, setReady] = useState(false);
  const [broken, setBroken] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [challenge, setChallenge] = useState<{ url: string; creq: string; paymentId: number } | null>(null);
  const [check, setCheck] = useState<{ title: string; message: string } | null>(null);
  const [soldOut, setSoldOut] = useState(false);
  const [couponGone, setCouponGone] = useState(false);
  const [refused, setRefused] = useState(afterRefusal);
  const [sending, setSending] = useState(false);
  const [unknown, setUnknown] = useState(false);
  const [pix, setPix] = useState(false);
  const [toCart, setToCart] = useState(false);
  const busy = useRef(false);
  const rejected = useRef(false);
  // O mesmo que refused, lido na hora do envio, sem depender de quando o formulário foi montado.
  const refusedNow = useRef(afterRefusal);
  const sent = useRef(false);
  const notice = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const challengeForm = useRef<HTMLFormElement>(null);
  const orderURL = `/pedido/${orderId}`;

  useEffect(() => {
    if (blocked || challenge || check) {
      return;
    }
    let cancelled = false;
    let controller: { unmount?: () => void } | null = null;
    setReady(false);
    setUnknown(false);
    // Com a chave ou a consulta falhando, o componente não avisa. Depois de um envio o
    // limite não vale: a tela não pode afirmar que nada foi cobrado.
    const late = window.setTimeout(() => {
      if (!sent.current) {
        setBroken(true);
      }
    }, LOAD_TIMEOUT_MS);
    loadSDK()
      .then(async () => {
        if (cancelled) {
          return;
        }
        const mp = new window.MercadoPago(form.publicKey, { locale: "pt-BR" });
        controller = await mp.bricks().create("cardPayment", CONTAINER, {
          initialization: { amount: form.amountBRL, payer: { email } },
          customization: {
            paymentMethods: { minInstallments: 1, maxInstallments: form.maxInstallments },
            visual: CARD_BRICK_VISUAL,
          },
          callbacks: {
            onReady: () => {
              window.clearTimeout(late);
              setReady(true);
            },
            onError: (err: BrickError) => {
              if (cancelled || busy.current) {
                return;
              }
              if (brickBroke(err)) {
                setBroken(true);
              } else if (unknownCard(err)) {
                setUnknown(true);
              }
            },
            onBinChange: () => setUnknown(false),
            onSubmit: (data: BrickFormData) => pay(data),
          },
        });
      })
      .catch(() => {
        if (!cancelled) {
          setBroken(true);
        }
      });
    return () => {
      cancelled = true;
      window.clearTimeout(late);
      controller?.unmount?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round, blocked, challenge, check]);

  // O aviso do número sai quando o número muda, inclusive apagado.
  useEffect(() => {
    if (!unknown) {
      return;
    }
    const onMessage = (e: MessageEvent) => {
      if (binChanged(e.origin, e.data)) {
        setUnknown(false);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [unknown]);

  // Quem tocou em PAGAR está no fim da tela, e toda resposta aparece no começo do quadro.
  useEffect(() => {
    if (sending || message || check || challenge || soldOut) {
      notice.current?.focus({ preventScroll: true });
      panel.current?.scrollIntoView({ block: "start", behavior: "instant" });
    }
  }, [sending, message, round, check, challenge, soldOut]);

  useEffect(() => {
    if (!challenge) {
      return;
    }
    challengeForm.current?.submit();
    const onMessage = (e: MessageEvent) => {
      if (challengeDone(e.data)) {
        markChallengeConfirmed(orderId);
        window.location.assign(`${orderURL}?payment_id=${challenge.paymentId}`);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [challenge, orderURL, orderId]);

  const pay = async (data: BrickFormData): Promise<void> => {
    // Cada toque gera um código de cartão novo: dois juntos seriam duas cobranças.
    if (busy.current) {
      return;
    }
    busy.current = true;
    sent.current = true;
    setSending(true);
    setMessage(null);
    setPix(false);
    markCardSent(orderId, rejected.current);
    let status = 0;
    let reply: CardPayReply = {};
    try {
      const res = await fetch(`/api/pedido/${orderId}/cartao`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cardPayBody(data, deviceID())),
      });
      status = res.status;
      reply = (await res.json().catch(() => ({}))) as CardPayReply;
    } catch {
      status = 599;
    }
    const outcome = cardOutcome(status, reply, refusedNow.current);
    if (outcome.kind === "retry" || outcome.kind === "fallback" || outcome.kind === "soldout" || outcome.kind === "couponGone" || (outcome.kind === "check" && !outcome.sent)) {
      clearCardSent(orderId);
      busy.current = false;
      setSending(false);
    }
    // O carrinho só ignora a falta do item enquanto este pedido o segura (lote 123).
    if ((outcome.kind === "retry" && outcome.rejected) || outcome.kind === "soldout" || outcome.kind === "couponGone") {
      markCartOrderHeld(orderId, false);
    } else if (outcome.kind === "waiting" || outcome.kind === "challenge" || (outcome.kind === "check" && outcome.sent)) {
      markCartOrderHeld(orderId, true);
    }
    switch (outcome.kind) {
      case "paid":
        window.location.assign(orderURL);
        return;
      case "waiting":
        window.location.assign(outcome.paymentId ? `${orderURL}?payment_id=${outcome.paymentId}` : orderURL);
        return;
      case "challenge":
        rememberChallenge(orderId);
        setChallenge({ url: outcome.url, creq: outcome.creq, paymentId: outcome.paymentId });
        return;
      case "fallback":
        setMessage(outcome.message);
        setToCart(outcome.toCart);
        setBlocked(true);
        return;
      case "check":
        setCheck({ title: outcome.title, message: outcome.message });
        return;
      case "soldout":
        setSoldOut(true);
        return;
      case "couponGone":
        setCouponGone(true);
        return;
      case "retry":
        rejected.current = rejected.current || outcome.rejected;
        if (outcome.rejected) {
          setRefused(true);
          refusedNow.current = true;
        }
        setPix(offersPix(outcome));
        setMessage(outcome.message);
        setRound((n) => n + 1);
        return;
    }
  };

  if (soldOut || couponGone) {
    return (
      <div ref={panel} className={`${CARD} mx-auto max-w-[560px]`}>
        <p className={EYEBROW}>PEDIDO #{number} · CARTÃO</p>
        <h2 className={TITLE}>{soldOut ? "Este item acabou de ser vendido" : "O cupom deste pedido acabou"}</h2>
        <p role="alert" className={NOTICE}>
          {soldOut
            ? "Este item acabou de ser vendido. Nada foi cobrado agora."
            : "O cupom acabou de ser usado em outro pedido. Nada foi cobrado agora."}
        </p>
        <p className="mt-4 text-[15px] text-[#c9c9d1]">
          {soldOut
            ? "Depois da recusa do cartão, o item voltou para a loja e outra pessoa comprou. Volte ao carrinho para ver o que ainda tem."
            : "Depois da recusa do cartão, o último uso do cupom foi para outra pessoa. Volte ao carrinho para fazer um pedido novo."}
        </p>
        <a href="/carrinho" className={BUTTON}>
          VOLTAR AO CARRINHO
        </a>
        <WhatsAppLink
          href={STORE_WHATSAPP_URL}
          origin="cartao"
          className="mt-3 inline-flex min-h-11 items-center text-sm text-brand-soft underline underline-offset-4"
        >
          Falar no WhatsApp
        </WhatsAppLink>
      </div>
    );
  }

  if (check) {
    return (
      <div ref={panel} className={`${CARD} mx-auto max-w-[560px]`}>
        <p className={EYEBROW}>PEDIDO #{number} · CARTÃO</p>
        <h2 className={TITLE}>{check.title}</h2>
        <p role="alert" className={NOTICE}>
          {check.message}
        </p>
        <p className="mt-4 text-[15px] text-[#c9c9d1]">
          Abra o pedido para ver se o pagamento entrou. A página do pedido atualiza sozinha.
        </p>
        <a href={orderURL} className={BUTTON}>
          CONFERIR PEDIDO
        </a>
        <WhatsAppLink
          href={STORE_WHATSAPP_URL}
          origin="cartao"
          className="mt-3 inline-flex min-h-11 items-center text-sm text-brand-soft underline underline-offset-4"
        >
          Falar no WhatsApp
        </WhatsAppLink>
      </div>
    );
  }

  // Com o cartão a caminho ou o banco confirmando, nada mais na tela: nem outro jeito de
  // pagar, nem a confiança. O formulário só se esconde: na recusa ele volta.
  const waiting = sending && !challenge;
  const closed = blocked || broken;
  // Depois de uma recusa no site a reserva foi solta, e a página do Mercado Pago cobraria sem
  // conferir o estoque: sem formulário, a saída é o carrinho (lote 125, G383 e pedido do CEO).
  const cartExit = toCart || (broken && refused);
  const alone = sending || challenge !== null;

  return (
    <div className={alone ? "" : "grid gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,.85fr)] lg:items-start"}>
      <div ref={panel} className={`${CARD} min-w-0 ${waiting ? "mx-auto max-w-[560px]" : ""}`}>
        <p className={EYEBROW}>PEDIDO #{number} · CARTÃO</p>
        <h2 className={TITLE}>{waiting ? "Enviando o pagamento" : "Pague com cartão"}</h2>

        {waiting ? (
          <div role="status" className="mt-5 flex items-center gap-4">
            <span
              aria-hidden
              className="h-9 w-9 shrink-0 animate-spin rounded-full border-4 border-outline border-t-brand motion-reduce:animate-none"
            />
            <p className="text-[15px] text-white">Não feche esta página nem pague de novo.</p>
          </div>
        ) : (
          <div className="mt-3 border-t-[3px] border-outline pt-3">
            <p className="flex items-baseline justify-between gap-3 font-pixel">
              <span className="text-[10px] text-white">TOTAL</span>
              <span className="text-[18px] text-brand">{brl(Math.round(form.amountBRL * 100))}</span>
            </p>
            <p className="mt-1 text-right text-[13px] text-[#c9c9d1]">
              em até {form.maxInstallments}x{SEM_JUROS} no cartão
            </p>
          </div>
        )}

        {message && (
          <div ref={notice} role="alert" tabIndex={-1} className={`${NOTICE} outline-none`}>
            <p>{message}</p>
          </div>
        )}

        {message && pix && (
          <div>
            <button type="button" onClick={onPix} className={BUTTON}>
              PAGAR NO PIX
            </button>
            <Link
              href="/carrinho"
              className="mt-1 inline-flex min-h-11 items-center text-sm text-brand-soft underline underline-offset-4"
            >
              Voltar ao carrinho
            </Link>
          </div>
        )}

        {challenge && (
          <div className="mt-4">
            <p className="text-[15px] text-white">Seu banco pediu uma confirmação. Siga as instruções abaixo.</p>
            <iframe
              name="collecta-3ds"
              title="Confirmação do banco"
              className="mt-3 h-[440px] w-full rounded-[10px] bg-white min-[981px]:h-[600px] min-[981px]:w-[500px]"
            />
            <form ref={challengeForm} method="post" action={challenge.url} target="collecta-3ds" className="hidden">
              <input type="hidden" name="creq" value={challenge.creq} />
            </form>
            <a
              href={`${orderURL}?payment_id=${challenge.paymentId}`}
              onClick={() => markChallengeConfirmed(orderId)}
              className="mt-1 inline-flex min-h-11 items-center text-sm text-brand-soft underline underline-offset-4"
            >
              Já confirmei: ver meu pedido
            </a>
          </div>
        )}

        {!challenge && closed && (
          <div className="mt-4">
            {broken && (!message || refused) && (
              <p className="text-[15px] text-white">
                {brokenFormText({ sent: sent.current, refused, pixHere: pix && !afterRefusal })}
              </p>
            )}
            {/* Com PAGAR NO PIX na tela, o carrinho já está no link de baixo dele. */}
            {cartExit ? (
              !pix && (
                <a href="/carrinho" className={BUTTON}>
                  VOLTAR AO CARRINHO
                </a>
              )
            ) : (
              <a href={initPoint} className={BUTTON}>
                PAGAR NA PÁGINA DO MERCADO PAGO
              </a>
            )}
          </div>
        )}

        {!challenge && !closed && (
          <div className={sending ? "hidden" : ""}>
            {!ready && <p className="mt-4 text-sm text-[#c9c9d1]">Abrindo o formulário do cartão…</p>}
            {unknown && (
              <p role="alert" className={NOTICE}>
                Confira o número do cartão. O Mercado Pago não reconheceu esse número.
              </p>
            )}
            {/* O formulário traz 16px de folga dos lados, e tirá-la junta os campos dele. */}
            <div className="-mx-4">
              <div id={CONTAINER} key={round} />
            </div>
            {ready && (
              <div className="relative -mt-9 flex items-center gap-3">
                <span className="shrink-0 rounded-[8px] bg-white px-2.5 py-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/mercado-pago.svg" alt="Mercado Pago" width={84} className="block w-[84px]" />
                </span>
                <p className="text-[13px] leading-snug text-[#c9c9d1]">
                  Pagamento processado pelo Mercado Pago. A Collecta não vê nem guarda os dados do seu cartão.
                </p>
              </div>
            )}
            <div className="mt-3 border-t-[3px] border-outline pt-1">
              {/* Depois de uma recusa no cartão do site a reserva foi solta: a página do Mercado
                  Pago cobraria sem conferir o estoque, então o atalho some (lote 124, G381). Se o
                  formulário não abrir, a saída pela página continua no bloco de cima. */}
              {!refused && (
                <a
                  href={initPoint}
                  className="inline-flex min-h-11 items-center text-sm text-brand-soft underline underline-offset-4"
                >
                  Prefere pagar na página do Mercado Pago?
                </a>
              )}
              {/* A recusa solta a reserva no servidor: depois dela a frase muda. */}
              <p className="text-xs text-muted">
                {refused
                  ? "Depois da recusa, o item não fica mais reservado: conferimos o estoque antes de cobrar de novo."
                  : "Seus itens ficam reservados por 2 horas."}
              </p>
            </div>
          </div>
        )}
      </div>
      {!alone && <TrustBlock origin="pagamento" />}
    </div>
  );
}
