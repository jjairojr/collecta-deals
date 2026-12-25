import type { Order } from "./api";

// G955 (rodada 22/12, P3 e P9): o serviço do frete na célula do comprador e o campo do
// rastreio que o iPhone não amplia. Só tela: o frete gravado no pedido não muda.

/** PickupServiceID, JoinServiceID e VaultServiceID, em internal/shipping/shipping.go. */
const PICKUP_SERVICE = -1;
const JOIN_SERVICE = -2;
const VAULT_SERVICE = -3;

export interface ServiceBadge {
  /** "SEDEX", "PAC", ".Package", "Retirada"… */
  text: string;
  /** SEDEX: o cliente pagou pela pressa, e o selo ganha a borda âmbar. */
  rush: boolean;
}

/**
 * O selo do serviço embaixo da cidade. Em 1024 e no celular a coluna Frete fica fora da
 * caixa da tabela, e quem separa os pacotes não via o que é SEDEX e o que é PAC.
 */
export function serviceBadge(o: Pick<Order, "shipping">): ServiceBadge | null {
  switch (o.shipping.serviceID) {
    case PICKUP_SERVICE:
      return { text: "Retirada", rush: false };
    case JOIN_SERVICE:
      return { text: "Vai junto", rush: false };
    case VAULT_SERVICE:
      return { text: "Cofre", rush: false };
  }
  const text = (o.shipping.serviceName ?? "").trim();
  return text ? { text, rush: /^sedex/i.test(text) } : null;
}

/**
 * O campo do rastreio: 16 px abaixo de sm, porque com 14 px o Safari do iPhone amplia a
 * tela a cada toque. Largura inteira no celular. O código vai em maiúsculas, sem corretor.
 */
export const trackingInputProps = {
  className: "w-full font-mono text-base sm:w-48 sm:text-sm",
  autoCapitalize: "characters",
  autoComplete: "off",
  autoCorrect: "off",
  inputMode: "text",
  spellCheck: false,
} as const;
