// O que a página do pedido diz depois de pago: linha de cima, título e frase de
// cada situação (pago, enviado, entregue, retirado), e quando o código aparece.

import { isJoin, isPickup, serviceLabel, type PublicOrder } from "@/lib/checkout";

/** Pedaço da frase: texto, trecho em negrito ou o link do WhatsApp da loja. */
export type TextPart = string | { strong: string } | { whatsapp: string };

export interface OrderSituation {
  eyebrow: "PAGO" | "ENVIADO" | "ENTREGUE" | "RETIRADO";
  title: string;
  text: TextPart[];
  /** Saiu da loja: o aviso de pré-venda do pedido não vale mais. */
  sent: boolean;
  trackingCode?: string;
}

type SettledOrder = Pick<PublicOrder, "firstName" | "recipientFirstName" | "trackingCode"> & {
  status: "paid" | "shipped" | "delivered";
  shipping: Pick<PublicOrder["shipping"], "serviceID" | "serviceName" | "company">;
};

const FOLLOW_CODE = "Acompanhe a entrega pelo código de rastreio abaixo.";
const TALK_TO_US: TextPart[] = ["fale com a gente pelo ", { whatsapp: "WhatsApp" }, "."];

export function orderSituation(order: SettledOrder): OrderSituation {
  const { shipping, firstName } = order;
  const trackingCode = order.trackingCode?.trim() || undefined;

  if (isPickup(shipping.serviceID)) {
    if (order.status === "delivered") {
      return {
        eyebrow: "RETIRADO",
        title: `Pedido retirado, ${firstName}!`,
        text: ["Este pedido já foi ", { strong: "retirado na loja" }, ". Se algo não veio certo, ", ...TALK_TO_US],
        sent: true,
      };
    }
    // "Enviado" não quer dizer nada para quem busca na loja: fica igual a pago.
    return {
      eyebrow: "PAGO",
      title: `Pagamento confirmado, ${firstName}!`,
      text: ["Recebemos seu pagamento. Vamos combinar a ", { strong: "retirada na loja" }, " pelo ", { whatsapp: "WhatsApp" }, "."],
      sent: false,
    };
  }

  // Junto com outro pedido, o endereço e quem recebe são os do outro.
  const join = isJoin(shipping.serviceID);
  const base: TextPart = { strong: shipping.company };
  const to: TextPart[] = order.recipientFirstName ? ["para ", { strong: order.recipientFirstName }, " "] : [];
  const by: TextPart[] = [...to, "por ", { strong: serviceLabel(shipping.company, shipping.serviceName) }];

  switch (order.status) {
    case "paid":
      return {
        eyebrow: "PAGO",
        title: `Pagamento confirmado, ${firstName}!`,
        text: join
          ? ["Recebemos seu pagamento. Estes itens vão na mesma encomenda do ", base, "."]
          : ["Recebemos seu pagamento. Vamos preparar o envio ", ...by, " e te avisamos pelo WhatsApp com o código de rastreio."],
        sent: false,
      };
    case "shipped": {
      const pending = join
        ? "O código de rastreio é o mesmo dele."
        : "O código de rastreio ainda não foi registrado. Quando for, ele aparece nesta página.";
      return {
        eyebrow: "ENVIADO",
        title: `Pedido enviado, ${firstName}!`,
        text: [
          ...(join ? ["Enviamos estes itens na mesma encomenda do ", base] : ["Enviamos ", ...by]),
          `. ${trackingCode ? FOLLOW_CODE : pending}`,
        ],
        sent: true,
        trackingCode,
      };
    }
    case "delivered":
      return {
        eyebrow: "ENTREGUE",
        title: `Pedido entregue, ${firstName}!`,
        text: [
          ...(join ? ["A encomenda do ", base, ", com estes itens, foi entregue"] : ["A entrega ", ...by, " foi concluída"]),
          ". Se algo não chegou certo, ",
          ...TALK_TO_US,
        ],
        sent: true,
        trackingCode,
      };
  }
}

/** O link do convite para avaliar, igual ao teste do ReviewBox. */
const REVIEW_PATH = /^\/avaliar\/[a-f0-9]{32}$/;

/** A frase da situação já tem o WhatsApp (entregue, retirado e retirada a combinar). */
export function textTalks(parts: TextPart[]): boolean {
  return parts.some((p) => typeof p !== "string" && "whatsapp" in p);
}

/**
 * Lote 266 (G710): o botão "Falar deste pedido no WhatsApp" embaixo do pago, do enviado e
 * do entregue. Nunca dois WhatsApp na mesma tela: não entra quando a frase já tem o dela,
 * na retirada (o WhatsApp dela fica na frase ou no "Onde retirar"), nem no enviado com o
 * convite para avaliar, que traz o "Ainda não chegou?" (lote 257 C).
 */
export function talkButtonFits(
  order: Pick<PublicOrder, "status" | "reviewed" | "reviewPath"> & { shipping: Pick<PublicOrder["shipping"], "serviceID"> },
  situation: Pick<OrderSituation, "text">,
): boolean {
  if (textTalks(situation.text) || isPickup(order.shipping.serviceID)) {
    return false;
  }
  const invite = !order.reviewed && Boolean(order.reviewPath && REVIEW_PATH.test(order.reviewPath));
  return !(order.status === "shipped" && invite);
}

/** O código sem espaços, como o site da transportadora pede. */
export function plainCode(code: string): string {
  return code.replace(/\s+/g, "");
}

/**
 * Página de rastreio dos Correios, só para código no formato deles. Vale o código,
 * e não a transportadora do pedido: a loja pode ter trocado o envio.
 */
export function correiosTrackingURL(code: string): string | undefined {
  const plain = plainCode(code).toUpperCase();
  return /^[A-Z]{2}\d{9}[A-Z]{2}$/.test(plain)
    ? `https://rastreamento.correios.com.br/app/index.php?objetos=${plain}`
    : undefined;
}

/**
 * Abre o rastreio em aba nova. É chamado por um botão, nunca por um link: o GA4
 * registra o endereço de todo link externo tocado, e o código do cliente iria junto.
 */
export function openCorreiosTracking(code: string): void {
  const url = correiosTrackingURL(code);
  if (url) {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}
