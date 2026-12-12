// Quando a página do pedido confere de novo enquanto espera o pagamento.
import type { OrderStatus } from "@/lib/checkout";

export const POLL_MS = 3000;
/** Consultas rápidas: 60 de 3 em 3 s, uns 3 minutos. */
export const POLL_LIMIT = 60;
/** Depois delas, devagar. */
export const SLOW_POLL_MS = 15000;

/**
 * Espera até a próxima consulta, ou nulo para não agendar. O cartão sem resposta segue
 * sempre (pode cobrar a qualquer hora). O pedido pendente segue devagar depois das rápidas,
 * mas só com a aba à vista: escondida, para, e voltar à aba confere na hora. Pendente
 * só vale até o prazo do pedido: depois dele o servidor responde vencido, e a página para.
 */
export function nextPoll({
  status,
  confirming,
  early,
  visible,
}: {
  status: OrderStatus;
  confirming: boolean;
  /** Ainda dentro das consultas rápidas desde a última conferência pedida. */
  early: boolean;
  visible: boolean;
}): number | null {
  if (confirming) {
    return early ? POLL_MS : SLOW_POLL_MS;
  }
  if (status !== "pending") {
    return null;
  }
  if (early) {
    return POLL_MS;
  }
  return visible ? SLOW_POLL_MS : null;
}

/** Consultas seguidas sem resposta até a página dizer que não consegue falar com a loja. */
export const DOWN_AFTER = 2;
/** O JA PAGUEI fica em "CONFERINDO..." pelo menos isto: mais rápido, parece que nada aconteceu. */
export const CHECKING_MIN_MS = 1000;

export const STORE_DOWN = "Não conseguimos falar com a loja agora. Se você já pagou, não pague de novo. A página segue tentando sozinha.";

/** O que o último toque em JA PAGUEI respondeu: sem resposta, ou ainda sem o pagamento. */
export type CheckAnswer = "failed" | "waiting" | null;

/** A linha embaixo do JA PAGUEI, antes do link do WhatsApp (que fecha a frase). */
export const CHECK_HELP: Record<"none" | "failed" | "waiting", string> = {
  none: "Pagou e a página não mudou? Pode levar alguns segundos. Não pague de novo: ",
  failed: "Não deu para conferir agora. Tente de novo em alguns segundos. Se você já pagou, não pague de novo: ",
  waiting: "Ainda não recebemos este pagamento. Pode levar alguns segundos. Se você já pagou, não pague de novo: ",
};

/** Resposta da loja a um toque: nada a dizer se o pedido já mudou de tela (pago, por exemplo). */
export function answerFor(status: OrderStatus): CheckAnswer {
  return status === "pending" || status === "expired" || status === "cancelled" || status === "failed" ? "waiting" : null;
}

/**
 * O parágrafo de "Aguardando o pagamento" (Pix pela página do Mercado Pago, cartão ou pedido
 * antigo sem a forma de pagamento). late: passou das consultas rápidas e a frase de que a
 * página atualiza sozinha sai. canPay: há o botão VOLTAR AO PAGAMENTO.
 */
export function pendingText(method: "pix" | "card" | undefined, { late, canPay }: { late: boolean; canPay: boolean }): string {
  let text: string;
  switch (method) {
    case "pix":
      text = late
        ? "Ainda não recebemos o seu Pix. Depois de pagar, ele costuma cair em alguns segundos."
        : "Ainda não recebemos o seu Pix. Depois de pagar, ele costuma cair em alguns segundos, e esta página atualiza sozinha.";
      break;
    case "card":
      text = late
        ? "Ainda não recebemos a resposta do cartão. Se você já pagou, não pague de novo."
        : "Ainda não recebemos a resposta do cartão. Se você já pagou, não pague de novo: esta página atualiza sozinha.";
      break;
    default:
      text = late
        ? "Ainda não recebemos a confirmação do Mercado Pago."
        : "Ainda não recebemos a confirmação do Mercado Pago. Esta página atualiza sozinha.";
  }
  return canPay ? `${text} Se ainda não pagou, toque em Voltar ao pagamento.` : text;
}
