// The text of the refused order page (G375, Designer 11/12, CEO ok 17h52).
// "Nada foi cobrado." holds because the refused state only comes from a sure
// refusal; a send with no answer stays in "Estamos confirmando".

const STORE_TZ = "America/Sao_Paulo";

/** "2026-12-11T18:40:00Z" → "15h40" in Brasília; "9h05", no zero in front. Undefined when not a date. */
export function storeHour(iso: string | undefined): string | undefined {
  if (!iso) return undefined;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return undefined;
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: STORE_TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const hour = parts.find((p) => p.type === "hour")?.value;
  const minute = parts.find((p) => p.type === "minute")?.value;
  if (!hour || !minute) return undefined;
  return `${Number(hour) % 24}h${minute}`;
}

export interface RefusedOrder {
  held?: boolean;
  expiresAt?: string;
  paymentMethod?: "pix" | "card";
  /** Lote 121: a última recusa foi do cartão no site. */
  siteRefusal?: boolean;
  /** Lote 121: dá para tentar o cartão do site de novo nesta página. */
  cardForm?: unknown;
  /** A página do Mercado Pago, para TENTAR DE NOVO depois de recusa lá. */
  initPoint?: string;
}

/** The paragraph under "O pagamento não foi aprovado". */
export function refusedText(order: RefusedOrder): string {
  const card = order.paymentMethod === "card";
  if (order.held) {
    const hour = storeHour(order.expiresAt);
    const until = hour ? `até ${hour}` : "até o fim do prazo do pedido";
    // Sem a página do Mercado Pago, a tela só mostra VOLTAR AO CARRINHO (decisão do Lead, G382).
    const next = !order.initPoint
      ? "volte ao carrinho para pagar no Pix ou fazer um novo pedido."
      : card
        ? "tente outro cartão, ou volte ao carrinho e escolha Pix."
        : "tente de novo ou volte ao carrinho para pagar de outro jeito.";
    return `O Mercado Pago recusou o pagamento. Nada foi cobrado. Seus itens continuam reservados ${until}: ${next}`;
  }
  // G382: recusa no site sem nova tentativa aqui (só VOLTAR AO CARRINHO), sem prometer outro cartão.
  const noRetry = order.siteRefusal && !order.cardForm;
  const next = noRetry
    ? "Volte ao carrinho para pagar no Pix ou fazer um novo pedido."
    : card
      ? "Tente outro cartão, ou volte ao carrinho e escolha Pix."
      : "Tente de novo ou volte ao carrinho para pagar de outro jeito.";
  return `O Mercado Pago recusou o pagamento. Nada foi cobrado. Os itens não estão mais reservados e outra pessoa pode comprá-los. ${next}`;
}
