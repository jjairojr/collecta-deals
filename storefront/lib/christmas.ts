import { storeNow, storeToday } from "@/lib/preorder";
import { SHIPPING } from "@/lib/store";

/** Último dia em que um presente ainda chega a tempo. De 25/12 em diante não há aviso. */
const CHRISTMAS_EVE = "2026-12-24";

/**
 * Lote 272 (CEO, "N chega até dia 24"): nenhum envio por transportadora chega até 24/12, nem
 * em Goiânia. Até 24/12 toda transportadora leva este aviso; para o Natal só vale a retirada.
 */
export const CHRISTMAS_NOTE = "Não chega antes do Natal. Retire na loja em Goiânia até 24/12 às 20h.";

/** G869: o começo da caixa Entrega da página do produto até 24/12 (beforeChristmas). */
export const CHRISTMAS_MAIL_NOTE = "pelo correio, não chega antes do Natal.";

/** Lote 272: até 24/12 (pela data de Brasília), o tempo em que nenhuma transportadora tem data até o Natal. */
export function beforeChristmas(today: string = storeToday()): boolean {
  return today <= CHRISTMAS_EVE;
}

/**
 * Feriados nacionais (MM-DD) que caem no fim do ano, quando a conta mais pesa. Lote 192:
 * sem eles, o PAC para Porto Alegre comprado em 14/12 leria "sex, 25/12". Os outros
 * feriados ficam de fora: a cotação já é um prazo máximo, e a data diz "Previsão".
 */
const HOLIDAYS = new Set(["12-25", "01-01"]);

/**
 * G913 (texto exato do CEO, 21/12): 1 linha acima das transportadoras, no lugar do CHRISTMAS_NOTE
 * de cada cartão. G911: a mesma frase vai no carrinho até 24/12 (a Jadlog não é correio).
 */
export const CHRISTMAS_SHIPPING_LINE =
  "Nenhuma entrega chega antes do Natal. Retirada na loja em Goiânia até 24/12 às 20h ou a partir de 26/12.";

/**
 * G913 (Lead, 21/12): a linha única só vale quando TODAS as opções cotadas levam o aviso de
 * Natal (mayMissChristmas de cada uma). Lista vazia (sem cotação ainda) não conta. Se alguma
 * chega a tempo, cada cartão fica com o próprio aviso, como antes.
 */
export function allMissChristmas(misses: boolean[]): boolean {
  return misses.length > 0 && misses.every(Boolean);
}

/**
 * G913 (Designer, design.md "Rodada 21/12 noite · Natal"): 1ª linha da retirada no topo. Só
 * aparece junto com a linha única (todas as entregas sem chegar) e com CEP de Goiânia/região.
 */
export const CHRISTMAS_PICKUP_FIRST_LINE = "A única opção a tempo do Natal.";

/**
 * G913: "Goiânia ou região" = CEP de 74000-000 a 74999-999. Pela faixa dos Correios, 74000 a
 * 74899 é Goiânia e 74900 a 74999 é Aparecida de Goiânia, a cidade grudada nela (conferido no
 * ViaCEP em 21/12). É o mesmo "74" que o checkout falso já usa para Goiânia (checkoutfake.go).
 * Senador Canedo (752xx), Trindade (753xx) e Goianira (753xx) ficam de fora: veem a retirada
 * no lugar de sempre, com a linha do topo falando dela.
 */
export function isGoianiaCEP(cep: string): boolean {
  const d = cep.replace(/\D/g, "");
  return d.length === 8 && d.startsWith("74");
}

/**
 * G953 (E384, exceção do CEO 22/12): em 24/12 (quinta) a loja fecha às 20h (lib/store.ts).
 * Daí em diante a retirada é só a partir de 26/12, e nada promete "até 24/12 às 20h".
 */
const LAST_PICKUP = "2026-12-24T20:00";

/**
 * G953: se ainda dá para retirar antes do Natal, pela hora de Brasília (storeNow). Vale só para
 * os textos da retirada e para ela vir em 1º. O aviso do correio segue no beforeChristmas, até
 * 23h59. Uma data sozinha (AAAA-MM-DD) conta como o começo do dia.
 */
export function pickupBeforeChristmas(now: string = storeNow()): boolean {
  return now < LAST_PICKUP;
}

/**
 * G913 (CEO): até 24/12, com CEP de Goiânia ou região, a retirada vai para o 1º lugar, sem vir
 * marcada. Com CEP de fora, ou depois, a ordem de sempre. G953: só até 24/12 às 19h59.
 */
export function pickupFirstForChristmas(cep: string, now: string = storeNow()): boolean {
  return pickupBeforeChristmas(now) && isGoianiaCEP(cep);
}

/** Lote 264 (G828): 25/12 a loja não abre. Em 24/12 e 26/12 o horário é o normal. */
const STORE_CLOSED_DAY = "2026-12-25";

/** G835: a parte da retirada, repetida na caixa Entrega da página do produto. */
export const CHRISTMAS_PICKUP_NOTE = "Retirada até 24/12 às 20h ou a partir de 26/12.";

export const CHRISTMAS_CLOSED_NOTE = `Natal: loja fechada em 25/12. ${CHRISTMAS_PICKUP_NOTE}`;

/**
 * G953 (Designer 12735, Lead 12748): de 24/12 às 20h em diante, a parte da retirada dos avisos
 * diz só "a partir de 26/12". O aviso do correio fica igual e segue até 23h59 (beforeChristmas).
 */
export const CHRISTMAS_NOTE_LATE = "Não chega antes do Natal. Retirada na loja em Goiânia a partir de 26/12.";
export const CHRISTMAS_SHIPPING_LINE_LATE = "Nenhuma entrega chega antes do Natal. Retirada na loja em Goiânia a partir de 26/12.";
export const CHRISTMAS_PICKUP_NOTE_LATE = "Retirada a partir de 26/12.";
export const CHRISTMAS_CLOSED_NOTE_LATE = `Natal: loja fechada em 25/12. ${CHRISTMAS_PICKUP_NOTE_LATE}`;

/** G953: o aviso de cada transportadora e da Revisão, pela hora de Brasília. */
export function christmasNote(now: string = storeNow()): string {
  return pickupBeforeChristmas(now) ? CHRISTMAS_NOTE : CHRISTMAS_NOTE_LATE;
}

/** G953: a linha única acima das transportadoras e do carrinho, pela hora de Brasília. */
export function christmasShippingLine(now: string = storeNow()): string {
  return pickupBeforeChristmas(now) ? CHRISTMAS_SHIPPING_LINE : CHRISTMAS_SHIPPING_LINE_LATE;
}

/** G953: a retirada da caixa Entrega, pela hora de Brasília. */
export function christmasPickupNote(now: string = storeNow()): string {
  return pickupBeforeChristmas(now) ? CHRISTMAS_PICKUP_NOTE : CHRISTMAS_PICKUP_NOTE_LATE;
}

/** G953: o aviso da loja fechada em 25/12, pela hora de Brasília. */
export function christmasClosedNote(now: string = storeNow()): string {
  return pickupBeforeChristmas(now) ? CHRISTMAS_CLOSED_NOTE : CHRISTMAS_CLOSED_NOTE_LATE;
}

/**
 * Se o aviso da loja fechada no Natal aparece: até 25/12, pela data de Brasília. De 26/12
 * em diante, nada. Página estática ou ISR confere de novo no navegador (useChristmasClosed).
 */
export function showChristmasClosed(today: string = storeToday()): boolean {
  return today <= STORE_CLOSED_DAY;
}

/**
 * G1354 (CEO na G927: o Natal vai até o fim de 25/12; Lead: "depois de 25/12"): de 26/12 em
 * diante, pela data de Brasília, o guia de presente não fala mais de Natal (guideNow).
 */
export function afterChristmas(today: string = storeToday()): boolean {
  return today > STORE_CLOSED_DAY;
}

/**
 * G1064 (Jairo, 24/12): 31/12 e 01/01 a loja também não abre. Mesmo jeito do 25/12; a postagem
 * (HOLIDAYS) não muda: 31/12 segue dia útil para os Correios.
 */
const NEW_YEAR_EVE_CLOSED_DAY = "2026-12-31";
const NEW_YEAR_CLOSED_DAY = "2027-01-01";

/** G1064: de 26/12 até 31/12, os dois dias. Em 01/01, só ele: o 31/12 já passou. */
export const NEW_YEAR_CLOSED_NOTE = "Ano-Novo: loja fechada em 31/12 e 01/01.";
export const NEW_YEAR_CLOSED_NOTE_LAST = "Ano-Novo: loja fechada em 01/01.";

/**
 * G1064: se o aviso da loja fechada no Ano Novo aparece: quando o do Natal sai (26/12) até 01/01,
 * pela data de Brasília. De 02/01 em diante, nada. Página estática ou ISR confere de novo no
 * navegador (useNewYearClosed).
 */
export function showNewYearClosed(today: string = storeToday()): boolean {
  return today > STORE_CLOSED_DAY && today <= NEW_YEAR_CLOSED_DAY;
}

/** G1064: o aviso do Ano Novo de hoje, ou null fora de 26/12 a 01/01. */
export function newYearClosedNote(today: string = storeToday()): string | null {
  if (!showNewYearClosed(today)) {
    return null;
  }
  return today <= NEW_YEAR_EVE_CLOSED_DAY ? NEW_YEAR_CLOSED_NOTE : NEW_YEAR_CLOSED_NOTE_LAST;
}

/**
 * G1064: "aberta todos os dias" vale fora da semana do Ano Novo. De 26/12 até 01/01 a frase sai,
 * porque a loja fecha em 31/12 e 01/01. O horário de cada dia continua o mesmo.
 * G1102: no próprio 25/12 também sai, porque a loja está fechada. Em 24/12 fica.
 */
export function openEveryDay(today: string = storeToday()): boolean {
  return !christmasDay(today) && !showNewYearClosed(today);
}

/** G1102: hoje é o 25/12, o dia em que a loja não abre (o fim do showChristmasClosed). */
export function christmasDay(today: string = storeToday()): boolean {
  return today === STORE_CLOSED_DAY;
}

/**
 * Lote 276 (E323): os dias em que a loja não abre, para o specialOpeningHoursSpecification do
 * Google. 25/12 até o dia dele (showChristmasClosed); G1064: de 26/12 em diante, 31/12 e 01/01,
 * cada um até o dia dele. O mesmo tempo do aviso. O 24/12 é horário normal e não entra.
 * O HOLIDAYS segue à parte: só conta os dias úteis de postagem.
 */
export function storeClosedDays(today: string = storeToday()): string[] {
  if (showChristmasClosed(today)) {
    return [STORE_CLOSED_DAY];
  }
  return showNewYearClosed(today) ? [NEW_YEAR_EVE_CLOSED_DAY, NEW_YEAR_CLOSED_DAY].filter((day) => day >= today) : [];
}

/** A data (AAAA-MM-DD) `days` dias úteis depois de `date`: de segunda a sexta, sem 25/12 e 01/01. */
export function addBusinessDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  for (let left = days; left > 0; ) {
    d.setUTCDate(d.getUTCDate() + 1);
    const weekday = d.getUTCDay();
    if (weekday !== 0 && weekday !== 6 && !HOLIDAYS.has(d.toISOString().slice(5, 10))) {
      left--;
    }
  }
  return d.toISOString().slice(0, 10);
}

/**
 * O dia em que a loja posta: hoje mais os dias úteis de despacho ou, com pré-venda, a saída
 * mais tarde. Pré-venda com a data vencida não tem dia: undefined.
 */
function postedOn(lines: { shipsFrom?: string }[], today: string): string | undefined {
  const preorder = lines.flatMap((l) => (l.shipsFrom ? [l.shipsFrom] : []));
  if (preorder.some((d) => d < today)) {
    return undefined;
  }
  return [addBusinessDays(today, SHIPPING.handlingDays[1]), ...preorder].sort().at(-1);
}

/**
 * Se a opção de transportadora leva o aviso de Natal. Lote 272: até 24/12, toda transportadora,
 * qualquer que seja o prazo da cotação (o SEDEX de Goiânia também). De 25/12 em diante, nenhuma.
 * A retirada e o cofre não chamam esta conta. Os parâmetros ficam para quem já chama assim.
 */
export function mayMissChristmas(
  _deliveryDays: number,
  _lines: { shipsFrom?: string }[] = [],
  today: string = storeToday(),
): boolean {
  return beforeChristmas(today);
}

/**
 * G614 (lote 192): a previsão de entrega (AAAA-MM-DD): dia da postagem mais o prazo da
 * cotação, em dias úteis. Sem prazo (0) ou com pré-venda vencida, nenhuma data: o checkout
 * não inventa dia. Lote 272: até 24/12, uma previsão até 24/12 também não aparece, porque
 * nenhum envio chega antes do Natal; o checkout mostra só o prazo em dias e o aviso.
 */
export function deliveryBy(
  deliveryDays: number,
  lines: { shipsFrom?: string }[] = [],
  today: string = storeToday(),
): string | undefined {
  if (!(deliveryDays > 0)) {
    return undefined;
  }
  const posted = postedOn(lines, today);
  const by = posted && addBusinessDays(posted, deliveryDays);
  return by && beforeChristmas(today) && by <= CHRISTMAS_EVE ? undefined : by;
}

const WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

/** "2026-12-22" → "ter, 22/12". */
export function deliveryLabel(date: string): string {
  const weekday = WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()];
  return `${weekday}, ${date.slice(8, 10)}/${date.slice(5, 7)}`;
}

/** "até 5 dias úteis". */
export function businessDaysLabel(days: number): string {
  return `até ${days} ${days === 1 ? "dia útil" : "dias úteis"}`;
}
