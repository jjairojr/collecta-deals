"use client";

import { useEffect, useRef, useState } from "react";
import WhatsAppLink from "@/components/chrome/WhatsAppLink";
import { brl } from "@/lib/format";
import {
  MP_SDK,
  brickBroke,
  cardOutcome,
  cardPayBody,
  challengeDone,
  unknownCard,
  type BrickError,
  type BrickFormData,
  type CardForm,
  type CardPayReply,
} from "@/lib/card-in-site";
import { clearCardSent, markCardSent } from "@/lib/card-sent";
import { deviceID } from "@/lib/mercadopago-device";
import { STORE_WHATSAPP_URL } from "@/lib/store";

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    MercadoPago?: any;
  }
}

const CONTAINER = "collecta-card-brick";
const LOAD_TIMEOUT_MS = 15000;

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
 * fica à mão, como reserva, menos com um envio em andamento ou sem resposta: ali
 * ele cobraria de novo.
 */
export default function CardPaymentPanel({
  orderId,
  number,
  form,
  email,
  initPoint,
}: {
  orderId: string;
  number: number;
  form: CardForm;
  email: string;
  initPoint: string;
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
  const [refused, setRefused] = useState(false);
  const [sending, setSending] = useState(false);
  const [unknown, setUnknown] = useState(false);
  const busy = useRef(false);
  const rejected = useRef(false);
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
            visual: { style: { theme: "dark" } },
          },
          callbacks: {
            onReady: () => setReady(true),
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
      controller?.unmount?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round, blocked, challenge, check]);

  useEffect(() => {
    if (!challenge) {
      return;
    }
    challengeForm.current?.submit();
    const onMessage = (e: MessageEvent) => {
      if (challengeDone(e.data)) {
        window.location.assign(`${orderURL}?payment_id=${challenge.paymentId}`);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [challenge, orderURL]);

  const pay = async (data: BrickFormData): Promise<void> => {
    // Cada toque gera um código de cartão novo: dois juntos seriam duas cobranças.
    if (busy.current) {
      return;
    }
    busy.current = true;
    setSending(true);
    setMessage(null);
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
    const outcome = cardOutcome(status, reply);
    if (outcome.kind === "retry" || outcome.kind === "fallback" || outcome.kind === "soldout" || outcome.kind === "couponGone" || (outcome.kind === "check" && !outcome.sent)) {
      clearCardSent(orderId);
      busy.current = false;
      setSending(false);
    }
    switch (outcome.kind) {
      case "paid":
        window.location.assign(orderURL);
        return;
      case "waiting":
        window.location.assign(outcome.paymentId ? `${orderURL}?payment_id=${outcome.paymentId}` : orderURL);
        return;
      case "challenge":
        setChallenge({ url: outcome.url, creq: outcome.creq, paymentId: outcome.paymentId });
        return;
      case "fallback":
        setMessage(outcome.message);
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
        }
        setMessage(outcome.message);
        setRound((n) => n + 1);
        return;
    }
  };

  if (soldOut || couponGone) {
    return (
      <div className="sticker rounded-[14px] bg-surface p-5 sm:p-6 [--sh:5px]">
        <p className="font-pixel text-[9px] text-brand">PEDIDO #{number} · PAGAMENTO COM CARTÃO</p>
        <h2 className="mt-2 font-display text-2xl font-bold text-white">
          {soldOut ? "Este item acabou de ser vendido" : "O cupom deste pedido acabou"}
        </h2>
        <p role="alert" className="mt-4 rounded-[10px] bg-[#3a1020] px-4 py-3 text-[15px] text-white">
          {soldOut
            ? "Este item acabou de ser vendido. Nada foi cobrado agora."
            : "O cupom acabou de ser usado em outro pedido. Nada foi cobrado agora."}
        </p>
        <p className="mt-4 text-[15px] text-[#c9c9d1]">
          {soldOut
            ? "Depois da recusa do cartão, o item voltou para a loja e outra pessoa comprou. Volte ao carrinho para ver o que ainda tem."
            : "Depois da recusa do cartão, o último uso do cupom foi para outra pessoa. Volte ao carrinho para fazer um pedido novo."}
        </p>
        <a
          href="/carrinho"
          className="arcade-press sticker mt-4 flex min-h-[48px] w-full items-center justify-center rounded-[10px] bg-brand px-4 py-2 font-pixel text-[10px] text-white [--sh:3px]"
        >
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
      <div className="sticker rounded-[14px] bg-surface p-5 sm:p-6 [--sh:5px]">
        <p className="font-pixel text-[9px] text-brand">PEDIDO #{number} · PAGAMENTO COM CARTÃO</p>
        <h2 className="mt-2 font-display text-2xl font-bold text-white">{check.title}</h2>
        <p role="alert" className="mt-4 rounded-[10px] bg-[#3a1020] px-4 py-3 text-[15px] text-white">
          {check.message}
        </p>
        <p className="mt-4 text-[15px] text-[#c9c9d1]">
          Abra o pedido para ver se o pagamento entrou. A página do pedido atualiza sozinha.
        </p>
        <a
          href={orderURL}
          className="arcade-press sticker mt-4 flex min-h-[48px] w-full items-center justify-center rounded-[10px] bg-brand px-4 py-2 font-pixel text-[10px] text-white [--sh:3px]"
        >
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

  return (
    <div className="sticker rounded-[14px] bg-surface p-5 sm:p-6 [--sh:5px]">
      <p className="font-pixel text-[9px] text-brand">PEDIDO #{number} · PAGAMENTO COM CARTÃO</p>
      <h2 className="mt-2 font-display text-2xl font-bold text-white">Pague aqui mesmo</h2>
      <p className="mt-2 text-[15px] text-[#c9c9d1]">
        Total {brl(Math.round(form.amountBRL * 100))}, em até {form.maxInstallments}x. Os dados do cartão vão direto
        para o Mercado Pago, que processa o pagamento.{" "}
        {refused
          ? "Depois da recusa, o item não fica mais reservado: conferimos o estoque antes de cobrar de novo."
          : "Seu estoque está reservado por 2 horas."}
      </p>

      {message && (
        <p role="alert" className="mt-4 rounded-[10px] bg-[#3a1020] px-4 py-3 text-[15px] text-white">
          {message}
        </p>
      )}

      {challenge ? (
        <div className="mt-4">
          <p className="text-[15px] text-white">Seu banco pediu uma confirmação. Siga as instruções abaixo.</p>
          <iframe
            name="collecta-3ds"
            title="Confirmação do banco"
            className="mt-3 h-[520px] w-full rounded-[10px] bg-white"
          />
          <form ref={challengeForm} method="post" action={challenge.url} target="collecta-3ds" className="hidden">
            <input type="hidden" name="creq" value={challenge.creq} />
          </form>
          <a href={`${orderURL}?payment_id=${challenge.paymentId}`} className="mt-3 inline-block text-sm text-brand-soft underline underline-offset-4">
            Já confirmei: ver meu pedido
          </a>
        </div>
      ) : blocked || broken ? (
        <div className="mt-4">
          {broken && !message && (
            <p className="text-[15px] text-white">Não conseguimos abrir o formulário do cartão aqui.</p>
          )}
          <a
            href={initPoint}
            className="arcade-press sticker mt-3 flex min-h-[48px] items-center justify-center rounded-[10px] bg-brand px-4 py-2 font-pixel text-[10px] text-white [--sh:3px]"
          >
            PAGAR NA PÁGINA DO MERCADO PAGO
          </a>
        </div>
      ) : (
        <>
          {!ready && <p className="mt-4 text-sm text-[#c9c9d1]">Abrindo o formulário do cartão…</p>}
          {unknown && (
            <p role="alert" className="mt-4 rounded-[10px] bg-[#3a1020] px-4 py-3 text-[15px] text-white">
              Confira o número do cartão. O Mercado Pago não reconheceu esse número.
            </p>
          )}
          <div id={CONTAINER} key={round} className="mt-4" />
          {sending ? (
            <p role="status" className="mt-4 text-sm text-[#c9c9d1]">
              Enviando o pagamento. Não feche esta página nem pague de novo.
            </p>
          ) : (
            <a href={initPoint} className="mt-4 inline-block text-sm text-brand-soft underline underline-offset-4">
              Prefere pagar na página do Mercado Pago?
            </a>
          )}
        </>
      )}
    </div>
  );
}
