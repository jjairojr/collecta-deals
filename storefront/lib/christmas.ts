import { storeMoment, storeToday } from "@/lib/preorder";
import { SHIPPING } from "@/lib/store";

/** Último dia em que um presente ainda chega a tempo. De 25/12 em diante não há aviso. */
const CHRISTMAS_EVE = "2026-12-24";

/**
 * Lote 272 (CEO, "N chega até dia 24"): nenhum envio por transportadora chega até 24/12, nem
 * em Goiânia. Até 24/12 toda transportadora leva este aviso; para o Natal só vale a retirada.
 */
export const CHRISTMAS_NOTE = "Não chega antes do Natal. Retire na loja em Goiânia até 24/12 às 20h.";

/** G918: o mesmo aviso de 24/12 às 20h até o fim do dia, sem a retirada que já fechou. */
export const CHRISTMAS_NOTE_LATE = "Não chega antes do Natal.";

/** G918: o aviso de cada transportadora agora (CHRISTMAS_NOTE ou, depois das 20h de 24/12, o curto). */
export function christmasNote(moment: string = storeMoment()): string {
  return christmasPickupOpen(moment) ? CHRISTMAS_NOTE : CHRISTMAS_NOTE_LATE;
}

/** G869: o começo da caixa Entrega da página do produto até 24/12 (beforeChristmas). */
export const CHRISTMAS_MAIL_NOTE = "pelo correio, não chega antes do Natal.";

/** Lote 272: até 24/12 (pela data de Brasília), o tempo em que nenhuma transportadora tem data até o Natal. */
export function beforeChristmas(today: string = storeToday()): boolean {
  return today.slice(0, 10) <= CHRISTMAS_EVE;
}

/**
 * G918 (CEO): a retirada de Natal vai até 24/12 às 20h, hora de Brasília. Daí em diante some
 * "até 24/12 às 20h" e "A única opção a tempo do Natal". A hora vem do relógio de quem monta a
 * página (servidor ou navegador), sempre lida em Brasília (storeMoment).
 */
export const PICKUP_CUTOFF = "2026-12-24T20:00";

/** Se ainda dá para retirar na loja antes do Natal. Aceita data (AAAA-MM-DD) ou data e hora. */
export function christmasPickupOpen(moment: string = storeMoment()): boolean {
  return moment < PICKUP_CUTOFF;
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

/** G918: a linha de 24/12 às 20h até o fim do dia. */
export const CHRISTMAS_SHIPPING_LINE_LATE = "Nenhuma entrega chega antes do Natal. Retirada na loja em Goiânia a partir de 26/12.";

/** G918: a linha acima das transportadoras agora; de 25/12 em diante, nenhuma. */
export function christmasShippingLine(moment: string = storeMoment()): string | undefined {
  if (!beforeChristmas(moment)) {
    return undefined;
  }
  return christmasPickupOpen(moment) ? CHRISTMAS_SHIPPING_LINE : CHRISTMAS_SHIPPING_LINE_LATE;
}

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
 * G913 (CEO): até 24/12, com CEP de Goiânia ou região, a retirada vai para o 1º lugar, sem vir
 * marcada. Com CEP de fora, ou de 25/12 em diante, a ordem de sempre.
 */
export function pickupFirstForChristmas(cep: string, moment: string = storeMoment()): boolean {
  // G918: até 24/12 às 20h. Depois disso a retirada já não chega a tempo: volta ao lugar de sempre.
  return christmasPickupOpen(moment) && isGoianiaCEP(cep);
}

/** Lote 264 (G828): 25/12 a loja não abre. Em 24/12 e 26/12 o horário é o normal. */
const STORE_CLOSED_DAY = "2026-12-25";

/** G835: a parte da retirada, repetida na caixa Entrega da página do produto. */
export const CHRISTMAS_PICKUP_NOTE = "Retirada até 24/12 às 20h ou a partir de 26/12.";

export const CHRISTMAS_CLOSED_NOTE = `Natal: loja fechada em 25/12. ${CHRISTMAS_PICKUP_NOTE}`;

/** G918: de 24/12 às 20h até o fim de 25/12, a retirada só volta em 26/12. */
export const CHRISTMAS_PICKUP_NOTE_LATE = "Retirada a partir de 26/12.";

export const CHRISTMAS_CLOSED_NOTE_LATE = `Natal: loja fechada em 25/12. ${CHRISTMAS_PICKUP_NOTE_LATE}`;

/**
 * Se o aviso da loja fechada no Natal aparece: até 25/12, pela data de Brasília. De 26/12
 * em diante, nada. Página estática ou ISR confere de novo no navegador (useChristmasClosed).
 */
export function showChristmasClosed(today: string = storeToday()): boolean {
  return today.slice(0, 10) <= STORE_CLOSED_DAY;
}

/** G918: o aviso da loja fechada agora: com a retirada até 24/12 às 20h, depois sem ela; de 26/12 em diante, nenhum. */
export function christmasClosedNote(moment: string = storeMoment()): string | undefined {
  if (!showChristmasClosed(moment)) {
    return undefined;
  }
  return christmasPickupOpen(moment) ? CHRISTMAS_CLOSED_NOTE : CHRISTMAS_CLOSED_NOTE_LATE;
}

/** G918: a frase da retirada da caixa Entrega agora, pela mesma conta do aviso da loja fechada. */
export function christmasPickupNote(moment: string = storeMoment()): string | undefined {
  if (!showChristmasClosed(moment)) {
    return undefined;
  }
  return christmasPickupOpen(moment) ? CHRISTMAS_PICKUP_NOTE : CHRISTMAS_PICKUP_NOTE_LATE;
}

/**
 * Lote 276 (E323): os dias em que a loja não abre, para o specialOpeningHoursSpecification do
 * Google. Só 25/12, até o dia dele (showChristmasClosed). O 01/01 de HOLIDAYS só conta dias úteis
 * de postagem: nenhuma página diz que a loja fecha nesse dia, então ele não entra. O 24/12 é
 * horário normal e também não entra.
 */
export function storeClosedDays(today: string = storeToday()): string[] {
  return showChristmasClosed(today) ? [STORE_CLOSED_DAY] : [];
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
