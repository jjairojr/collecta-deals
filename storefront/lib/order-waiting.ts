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
