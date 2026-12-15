import type { Order } from "./api";
import { ApiError, isSwitchedOff, reasonOf } from "./errors";
import { dayAndTime, fullStamp, hasTime } from "./format";

// O aviso de rastreio que falhou de vez (G719, lote 227) ou que nunca vai sair (G722). O painel só avisa: nada é
// reenviado, e quem fala com o cliente é a loja.

export const TRACKING_FAILED_LINE = "Rastreio não avisado";

const reasons: Record<string, string> = {
  sem_whatsapp: "o número não tem WhatsApp",
  numero_invalido: "o WhatsApp diz que o número é inválido",
  // Os dois que o servidor calcula, sem hora de tentativa (G722).
  telefone_incompleto: "o telefone do pedido está incompleto",
  passou_do_prazo: "a mensagem do WhatsApp não saiu em até 3 dias da postagem, e o sistema não tenta mais",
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

/** A linha que fica no lugar da caixa depois de "Já avisei o cliente" (G751). null: não há o que dizer. */
export function trackingToldLine(o: Pick<Order, "status" | "trackingToldByHand">): string | null {
  const told = o.trackingToldByHand;
  if (!told || o.status !== "shipped") {
    return null;
  }
  return `${["Cliente avisado à mão", dayAndTime(told.at)].filter(Boolean).join(" em ")}.`;
}

/**
 * O que dizer quando o toque falha. Só a recusa do servidor prova que não salvou: sem resposta, pode ter salvado,
 * e repetir é seguro porque o servidor guarda a hora do primeiro toque.
 */
export function trackingToldError(err: unknown, undoing: boolean): string {
  const refused = err instanceof ApiError && (isSwitchedOff(err) || (err.status >= 400 && err.status < 500));
  if (!refused) {
    return undoing
      ? "Não deu para confirmar que desfez. Toque de novo em instantes."
      : "Não deu para confirmar que salvou. Toque de novo em instantes: repetir não muda a hora.";
  }
  const reason = reasonOf(err);
  return /nada foi salvo/i.test(reason) ? reason : `Não salvou: ${reason}`;
}

/** Algum pedido de Enviados está sem o aviso: põe o ponto na aba (G726). */
export function anyTrackingUntold(orders: Pick<Order, "status" | "trackingFailure">[]): boolean {
  return orders.some((o) => trackingFailureBox(o) !== null);
}
