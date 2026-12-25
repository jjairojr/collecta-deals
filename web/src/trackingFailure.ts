import type { Order } from "./api";
import { fullStamp, hasTime } from "./format";

// O aviso de rastreio que falhou de vez (G719, lote 227). O painel só avisa: nada é
// reenviado, e quem fala com o cliente é a loja.

export const TRACKING_FAILED_LINE = "Rastreio não avisado";

const reasons: Record<string, string> = {
  sem_whatsapp: "o número não tem WhatsApp",
  numero_invalido: "o WhatsApp diz que o número é inválido",
};

/**
 * A caixa do pedido aberto. null: não falhou, é pedido de antes de a loja guardar a falha ou
 * não está mais em Enviado (entregue, reembolsado ou cancelado, não há mais o que avisar).
 */
export function trackingFailureBox(o: Pick<Order, "status" | "trackingFailure">): string | null {
  const failure = o.trackingFailure;
  if (!failure || o.status !== "shipped") {
    return null;
  }
  const reason = reasons[failure.reason] ?? "a mensagem do WhatsApp falhou";
  const when = hasTime(failure.at) ? ` Tentativa de ${fullStamp(failure.at)}.` : "";
  return `${TRACKING_FAILED_LINE}: ${reason}. Envie o código pelo e-mail que está em Contato.${when}`;
}
