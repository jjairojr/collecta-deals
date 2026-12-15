import type { Order } from "./api";
import { fullStamp, hasTime } from "./format";

// O aviso de rastreio que falhou de vez (G719, lote 227). O painel só avisa: nada é
// reenviado, e quem fala com o cliente é a loja.

export const TRACKING_FAILED_LINE = "Rastreio não avisado";

const reasons: Record<string, string> = {
  sem_whatsapp: "o número não tem WhatsApp",
  numero_invalido: "o WhatsApp diz que o número é inválido",
};

/** A caixa do pedido aberto. null: não falhou, ou é pedido de antes de a loja guardar a falha. */
export function trackingFailureBox(o: Pick<Order, "trackingFailure">): string | null {
  const failure = o.trackingFailure;
  if (!failure) {
    return null;
  }
  const reason = reasons[failure.reason] ?? "a mensagem não foi entregue";
  const when = hasTime(failure.at) ? ` Tentativa de ${fullStamp(failure.at)}.` : "";
  return `${TRACKING_FAILED_LINE}: ${reason}. O cliente não recebeu o código.${when}`;
}
