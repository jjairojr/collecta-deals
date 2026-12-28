import { addBusinessDays, isGoianiaCEP, NEW_YEAR_CLOSED_NOTE, newYearClosedNote } from "@/lib/christmas";
import { storeNow } from "@/lib/preorder";
import { SHIPPING } from "@/lib/store";

/**
 * G1476 (design.md, "G1476 · Ano-Novo"): o aviso de que nenhuma entrega chega antes do Ano-Novo,
 * no guia de presente, na Retirada e na etapa da entrega do checkout. Sem cupom, desconto ou
 * frete novo: só texto e, na variante (a), a ordem das opções com CEP de Goiânia.
 *
 * A VARIANTE: o prazo da retirada antes do Ano-Novo, em hora de Brasília (AAAA-MM-DDTHH:MM).
 * - null: variante (b), sem data de retirada (padrão, até o Jairo responder).
 * - uma hora, como "2026-12-30T20:00": variante (a), "até 30/12 às 20h"; dali em diante,
 *   "a partir de 02/01". Só o Jairo confirma o dia e a hora.
 */
export const NEW_YEAR_PICKUP_UNTIL: string | null = "2026-12-30T20:00";

/** O último dia que conta como "antes do Ano-Novo" (até 23h59, pela data de Brasília). */
const NEW_YEAR_EVE = "2026-12-31";
/** O aviso começa quando o do Natal sai, como o da loja fechada (G1064). */
const AFTER_CHRISTMAS = "2026-12-26";

/** G1476: de 26/12 até 31/12 às 23h59. Em 01/01 fica só a nota de hoje; em 02/01, nada. */
export function beforeNewYear(now: string = storeNow()): boolean {
  const today = now.slice(0, 10);
  return today >= AFTER_CHRISTMAS && today <= NEW_YEAR_EVE;
}

/** "2026-12-30T20:00" → { day: "30/12", hour: "20h" }; com minutos, "20h30". */
export function pickupDeadline(until: string): { day: string; hour: string } {
  const minutes = until.slice(14, 16);
  return {
    day: `${until.slice(8, 10)}/${until.slice(5, 7)}`,
    hour: `${Number(until.slice(11, 13))}h${minutes === "00" ? "" : minutes}`,
  };
}

/** Variante (a) e ainda antes do prazo: dá para retirar antes do Ano-Novo. Na (b), nunca. */
export function pickupBeforeNewYear(now: string = storeNow(), until: string | null = NEW_YEAR_PICKUP_UNTIL): boolean {
  return until !== null && beforeNewYear(now) && now < until;
}

/** "até 30/12 às 20h", com espaço que não quebra antes da hora (como a GiftPickupLine, G846). */
function untilText(until: string): string {
  const { day, hour } = pickupDeadline(until);
  return `até ${day} às\u00a0${hour}`;
}

export const NEW_YEAR_SHIPPING_LINE_B = "Nenhuma entrega chega antes do Ano-Novo. Pela entrega, a previsão é a partir de 04/01.";
export const NEW_YEAR_SHIPPING_LINE_LATE = "Nenhuma entrega chega antes do Ano-Novo. Retirada na loja em Goiânia a partir de 02/01.";
export const NEW_YEAR_PICKUP_FIRST_LINE = "A única opção antes do Ano-Novo.";

/**
 * A linha só vale quando TODAS as transportadoras cotadas têm previsão depois de 31/12. Lista
 * vazia (sem cotação), uma sem previsão ou uma até 31/12: nada. Nunca diz "não chega" para um
 * envio que chega.
 */
export function allAfterNewYear(bys: (string | undefined)[]): boolean {
  return bys.length > 0 && bys.every((by) => by !== undefined && by > NEW_YEAR_EVE);
}

/** A linha acima das opções da entrega, ou null. `bys`: a previsão (deliveryBy) de cada transportadora. */
export function newYearShippingLine(
  bys: (string | undefined)[],
  now: string = storeNow(),
  until: string | null = NEW_YEAR_PICKUP_UNTIL,
): string | null {
  if (!beforeNewYear(now) || !allAfterNewYear(bys)) {
    return null;
  }
  if (until === null) {
    return NEW_YEAR_SHIPPING_LINE_B;
  }
  return pickupBeforeNewYear(now, until)
    ? `Nenhuma entrega chega antes do Ano-Novo. Retirada na loja em Goiânia ${untilText(until)} ou a partir de 02/01.`
    : NEW_YEAR_SHIPPING_LINE_LATE;
}

/**
 * A nota do cartão da Retirada (e do PickupPlace). Na (b), a de hoje (newYearClosedNote). Na (a),
 * até 31/12, ganha a parte da retirada; em 01/01, a de hoje; de 02/01 em diante, nada.
 */
export function newYearPickupNote(now: string = storeNow(), until: string | null = NEW_YEAR_PICKUP_UNTIL): string | null {
  if (until === null || !beforeNewYear(now)) {
    return newYearClosedNote(now.slice(0, 10));
  }
  return pickupBeforeNewYear(now, until)
    ? `${NEW_YEAR_CLOSED_NOTE} Retirada ${untilText(until)} ou a partir de 02/01.`
    : `${NEW_YEAR_CLOSED_NOTE} Retirada a partir de 02/01.`;
}

/**
 * Só na (a), antes do prazo, com CEP de Goiânia ou região e com a linha da entrega na tela: a
 * Retirada vai para o 1º lugar, com a 1ª linha. Nada vem marcado; preço e frete não mudam.
 */
export function pickupFirstForNewYear(
  cep: string,
  lineShown: boolean,
  now: string = storeNow(),
  until: string | null = NEW_YEAR_PICKUP_UNTIL,
): boolean {
  return lineShown && isGoianiaCEP(cep) && pickupBeforeNewYear(now, until);
}

/** Endereço da pergunta do Ano-Novo no guia de presente. */
export const NEW_YEAR_ID = "chega-antes-do-ano-novo";
export const NEW_YEAR_QUESTION = "O presente chega antes do Ano-Novo?";
export const NEW_YEAR_LINK = "Chega antes do Ano-Novo?";
export const NEW_YEAR_ANSWER_B =
  "Pela entrega, a previsão é a partir de 04/01, também em Goiânia. Em Goiânia, você pode escolher a retirada na loja e combinar o dia pelo WhatsApp. A loja fecha em 31/12 e 01/01.";
export const NEW_YEAR_ANSWER_LATE =
  "Pela entrega, não: a previsão é a partir de 04/01. A loja fecha em 31/12 e 01/01, e a retirada volta em 02/01.";

/**
 * O guia diz "a previsão é a partir de 04/01, também em Goiânia" sem conta de CEP. Isso só é
 * verdade quando nem o envio mais rápido (1 dia útil depois da postagem) chega até 31/12: de
 * 29/12 em diante. Em 28/12 o SEDEX de Goiânia ainda tem previsão de 31/12, e a pergunta espera.
 */
export function newYearGuideAsk(now: string = storeNow()): boolean {
  const today = now.slice(0, 10);
  return beforeNewYear(now) && addBusinessDays(addBusinessDays(today, SHIPPING.handlingDays[1]), 1) > NEW_YEAR_EVE;
}

/** A resposta do guia, ou null fora do tempo (newYearGuideAsk). */
export function newYearAnswer(now: string = storeNow(), until: string | null = NEW_YEAR_PICKUP_UNTIL): string | null {
  if (!newYearGuideAsk(now)) {
    return null;
  }
  if (until === null) {
    return NEW_YEAR_ANSWER_B;
  }
  return pickupBeforeNewYear(now, until)
    ? `Pela entrega, não: a previsão é a partir de 04/01, também em Goiânia. Para ter antes do Ano-Novo, retire na loja em Goiânia ${untilText(until)}, de graça: escolha a retirada no checkout. A loja fecha em 31/12 e 01/01.`
    : NEW_YEAR_ANSWER_LATE;
}
