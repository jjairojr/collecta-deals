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

export interface BrickError {
  type?: string;
  message?: string;
}

/**
 * O formulário parou? O Mercado Pago também avisa por aqui o que a pessoa resolve nos
 * campos, como um número que ele não reconhece, com type "non_critical": ele segue na tela.
 */
export function brickBroke(err: BrickError | undefined): boolean {
  return err?.type !== "non_critical";
}

const SECURE_FIELDS = "https://secure-fields.mercadopago.com";

/**
 * O campo do número (um quadro do Mercado Pago) avisa a página quando o começo do número
 * muda, também quando ele é apagado. O onBinChange do formulário só repassa os números.
 */
export function binChanged(origin: string, data: unknown): boolean {
  if (origin !== SECURE_FIELDS) {
    return false;
  }
  let msg: unknown = data;
  if (typeof data === "string") {
    try {
      msg = JSON.parse(data);
    } catch {
      return false;
    }
  }
  const m = msg as { message?: unknown; data?: { field?: unknown } } | null;
  return m?.message === "binChange" && m.data?.field === "cardNumber";
}

/** O começo do número digitado não é de nenhum cartão que o Mercado Pago aceita. */
export function unknownCard(err: BrickError | undefined): boolean {
  return err?.message === "no_payment_method_for_provided_bin";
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
  /** Falso só quando o servidor tem certeza de que este envio não cobrou. */
  mayHaveCharged?: boolean;
}

export type CardOutcome =
  | { kind: "paid" }
  | { kind: "challenge"; url: string; creq: string; paymentId: number }
  | { kind: "waiting"; paymentId: number }
  | { kind: "retry"; message: string; rejected: boolean }
  /** Sem cartão aqui. toCart: a saída é o carrinho, não a página do Mercado Pago. */
  | { kind: "fallback"; message: string; toCart: boolean }
  /** O item foi vendido depois de uma recusa; nada foi cobrado. */
  | { kind: "soldout" }
  /** O cupom da loja acabou depois de uma recusa; nada foi cobrado. */
  | { kind: "couponGone" }
  /** Nenhum botão de pagar. sent: pode ter cobrado. */
  | { kind: "check"; title: string; message: string; sent: boolean };

/**
 * Saída sem nova tentativa no cartão, como no G382: o carrinho, para o Pix ou um pedido
 * novo. A tela põe VOLTAR AO CARRINHO logo abaixo.
 */
export const TO_CART = "Volte ao carrinho para pagar no Pix ou fazer um novo pedido.";
/**
 * Texto do formulário do cartão que não abre. No checkout, depois de uma recusa, o PAGAR NO PIX
 * e o link do carrinho já estão na tela (pixHere): a frase aponta para eles, sem botão novo
 * (lote 125, ajuste do Designer). Na página do pedido e antes de recusa, nada muda.
 */
export function brokenFormText({ sent, refused, pixHere }: { sent: boolean; refused: boolean; pixHere: boolean }): string {
  if (refused && pixHere) return "Não conseguimos abrir o formulário do cartão de novo. Pague no Pix ou volte ao carrinho.";
  return `Não conseguimos abrir o formulário do cartão aqui.${sent ? "" : " Nada foi cobrado."}${refused ? ` ${TO_CART}` : ""}`;
}
/** Na recusa certa, a tela mostra o botão PAGAR NO PIX logo abaixo. */
const OTHER_WAY = "Tente outro cartão ou pague no Pix.";

const REJECTIONS: Record<string, string> = {
  cc_rejected_bad_filled_card_number: "Confira o número do cartão.",
  cc_rejected_bad_filled_date: "Confira a validade do cartão.",
  cc_rejected_bad_filled_security_code: "Confira o código de segurança (CVV).",
  cc_rejected_bad_filled_other: "Confira os dados do cartão.",
  cc_rejected_insufficient_amount: `O cartão não tem limite para esse valor. ${OTHER_WAY}`,
  cc_rejected_call_for_authorize:
    "O banco pediu para você autorizar a compra. Ligue para o banco ou use outro cartão.",
  cc_rejected_card_disabled: "O cartão está bloqueado para compras online. Ative no app do banco ou use outro cartão.",
  cc_rejected_max_attempts: `Muitas tentativas com esse cartão. ${OTHER_WAY}`,
  // A análise de risco do Mercado Pago olha a compra, não só o cartão: outro cartão
  // costuma voltar recusado, e conferir os dados não muda nada.
  cc_rejected_high_risk:
    "O Mercado Pago recusou o pagamento na análise de segurança dele. Nada foi cobrado. Pague no Pix: a entrega e os seus dados continuam preenchidos.",
  cc_rejected_blacklist: `O Mercado Pago recusou esse cartão por segurança. ${OTHER_WAY}`,
};

const GENERIC_REJECTION = `O pagamento foi recusado. ${OTHER_WAY}`;

const UNSURE: CardOutcome = {
  kind: "check",
  title: "Estamos confirmando o seu pagamento",
  message: "Não recebemos a resposta do pagamento. Ele pode ter sido aprovado: não pague de novo.",
  sent: true,
};

/**
 * O que fazer com a resposta do servidor ao envio do cartão. Sem a certeza de que não
 * cobrou (resposta perdida, erro, servidor antigo que não diz), a tela não oferece pagar.
 * afterRefusal: já houve recusa no cartão do site, e a reserva foi solta.
 */
export function cardOutcome(httpStatus: number, reply: CardPayReply, afterRefusal = false): CardOutcome {
  const notCharged = reply.mayHaveCharged === false;
  // Cinco tentativas: em geral vêm depois de recusas, com a reserva já solta, e a página do
  // Mercado Pago cobraria sem conferir o estoque. O 429 sai antes de qualquer envio ao
  // Mercado Pago, então nada foi cobrado agora (lote 125, G383).
  if (httpStatus === 429) {
    return { kind: "fallback", message: `Muitas tentativas neste pedido. Nada foi cobrado agora. ${TO_CART}`, toCart: true };
  }
  if (httpStatus === 409 && reply.error === "esgotado" && notCharged) {
    return { kind: "soldout" };
  }
  if (httpStatus === 409 && reply.error === "cupom_esgotado" && notCharged) {
    return { kind: "couponGone" };
  }
  if (httpStatus === 503 && reply.error === "estoque_indisponivel" && notCharged) {
    return { kind: "retry", message: "Não conseguimos conferir o estoque agora. Nada foi cobrado. Tente de novo em instantes.", rejected: false };
  }
  if (httpStatus === 409) {
    return {
      kind: "check",
      title: "Confira o seu pedido",
      message: "Este pedido não aceita mais pagamento. Confira o pedido antes de fazer um novo.",
      sent: false,
    };
  }
  if (httpStatus === 422 && notCharged) {
    return { kind: "retry", message: "Confira os dados do cartão e tente de novo.", rejected: false };
  }
  if (httpStatus === 400 || httpStatus === 401 || httpStatus === 404 || (httpStatus >= 500 && notCharged)) {
    // Depois de uma recusa, a página do Mercado Pago cobraria sem conferir o estoque (lote 125, G386).
    return afterRefusal
      ? { kind: "fallback", message: `O pagamento com cartão aqui está fora do ar. Nada foi cobrado. ${TO_CART}`, toCart: true }
      : { kind: "fallback", message: "O pagamento com cartão aqui está fora do ar. Nada foi cobrado. Pague na página do Mercado Pago.", toCart: false };
  }
  if (httpStatus !== 200) {
    return UNSURE;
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
      if (reply.statusDetail === "cc_rejected_duplicated_payment") {
        return { kind: "check", title: "Confira o seu pedido", message: "Esse pagamento já foi feito. Não pague de novo.", sent: true };
      }
      return { kind: "retry", message: REJECTIONS[reply.statusDetail ?? ""] ?? GENERIC_REJECTION, rejected: true };
  }
  return UNSURE;
}

/**
 * O botão PAGAR NO PIX só vem com a recusa certa do Mercado Pago. Envio sem resposta,
 * pagamento em análise, desafio do banco, erro de dados ou formulário fora do ar não
 * mostram: ali pode ter cobrado, ou o cartão ainda pode passar.
 */
export function offersPix(outcome: CardOutcome): boolean {
  return outcome.kind === "retry" && outcome.rejected;
}

/** O 3DS do banco avisa o fim do desafio por postMessage com status COMPLETE. */
export function challengeDone(data: unknown): boolean {
  return typeof data === "object" && data !== null && (data as { status?: unknown }).status === "COMPLETE";
}
