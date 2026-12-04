// Cartão pago no próprio site (Card Payment Brick do Mercado Pago). O servidor
// só manda `cardForm` no pedido criado quando a chave MP_CARTAO_NO_SITE está
// ligada; sem ele, o cartão segue para a página do Mercado Pago como antes.

export const MP_SDK = "https://sdk.mercadopago.com/js/v2";

export interface CardForm {
  publicKey: string;
  amountBRL: number;
  maxInstallments: number;
}

/** O que o Brick devolve no envio (campos usados aqui). */
export interface BrickFormData {
  token?: string;
  payment_method_id?: string;
  issuer_id?: string | number;
  installments?: number;
  payer?: { identification?: { type?: string; number?: string } };
}

export interface CardPayBody {
  token: string;
  paymentMethodId: string;
  issuerId: string;
  installments: number;
  identification: { type: string; number: string };
  deviceId: string;
}

export function cardPayBody(data: BrickFormData, deviceId: string): CardPayBody {
  return {
    token: String(data.token ?? ""),
    paymentMethodId: String(data.payment_method_id ?? ""),
    issuerId: data.issuer_id == null ? "" : String(data.issuer_id),
    installments: Number(data.installments) || 1,
    identification: {
      type: String(data.payer?.identification?.type ?? ""),
      number: String(data.payer?.identification?.number ?? ""),
    },
    deviceId,
  };
}

export interface CardPayReply {
  status?: string;
  statusDetail?: string;
  paymentId?: number;
  challenge?: { url: string; creq: string };
  error?: string;
}

export type CardOutcome =
  | { kind: "paid" }
  | { kind: "challenge"; url: string; creq: string; paymentId: number }
  | { kind: "waiting"; paymentId: number }
  | { kind: "retry"; message: string }
  | { kind: "fallback"; message: string };

const REJECTIONS: Record<string, string> = {
  cc_rejected_bad_filled_card_number: "Confira o número do cartão.",
  cc_rejected_bad_filled_date: "Confira a validade do cartão.",
  cc_rejected_bad_filled_security_code: "Confira o código de segurança (CVV).",
  cc_rejected_bad_filled_other: "Confira os dados do cartão.",
  cc_rejected_insufficient_amount: "O cartão não tem limite para esse valor. Tente outro cartão ou pague no Pix.",
  cc_rejected_call_for_authorize:
    "O banco pediu para você autorizar a compra. Ligue para o banco ou use outro cartão.",
  cc_rejected_card_disabled: "O cartão está bloqueado para compras online. Ative no app do banco ou use outro cartão.",
  cc_rejected_duplicated_payment: "Esse pagamento já foi feito. Confira o pedido antes de tentar de novo.",
  cc_rejected_max_attempts: "Muitas tentativas com esse cartão. Use outro cartão ou pague no Pix.",
  cc_rejected_high_risk: "O Mercado Pago recusou esse cartão por segurança. Tente outro cartão ou pague no Pix.",
  cc_rejected_blacklist: "O Mercado Pago recusou esse cartão por segurança. Tente outro cartão ou pague no Pix.",
};

const GENERIC_REJECTION = "O pagamento foi recusado. Tente outro cartão ou pague no Pix.";

/** O que fazer com a resposta do servidor ao envio do cartão. */
export function cardOutcome(httpStatus: number, reply: CardPayReply): CardOutcome {
  if (httpStatus === 429) {
    return { kind: "fallback", message: "Muitas tentativas neste pedido. Pague na página do Mercado Pago ou faça um pedido novo no Pix." };
  }
  if (httpStatus === 409 || httpStatus === 404) {
    return { kind: "fallback", message: "Este pedido não aceita mais pagamento. Confira o pedido ou faça um novo." };
  }
  if (httpStatus === 422) {
    return { kind: "retry", message: "Confira os dados do cartão e tente de novo." };
  }
  if (httpStatus >= 400) {
    return { kind: "fallback", message: "O pagamento com cartão está fora do ar agora. Pague na página do Mercado Pago." };
  }
  const id = reply.paymentId ?? 0;
  switch (reply.status) {
    case "approved":
      return { kind: "paid" };
    case "pending":
    case "in_process":
      if (reply.challenge?.url && reply.challenge.creq) {
        return { kind: "challenge", url: reply.challenge.url, creq: reply.challenge.creq, paymentId: id };
      }
      return { kind: "waiting", paymentId: id };
    case "rejected":
    case "cancelled":
      return { kind: "retry", message: REJECTIONS[reply.statusDetail ?? ""] ?? GENERIC_REJECTION };
  }
  return { kind: "retry", message: GENERIC_REJECTION };
}

/** O 3DS do banco avisa o fim do desafio por postMessage com status COMPLETE. */
export function challengeDone(data: unknown): boolean {
  return typeof data === "object" && data !== null && (data as { status?: unknown }).status === "COMPLETE";
}
