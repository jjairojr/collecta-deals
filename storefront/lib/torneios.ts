import { christmasClosedNote, christmasDay, newYearClosedNote, openEveryDay } from "@/lib/christmas";
import { storeToday } from "@/lib/preorder";
import { STORE_HOURS_TEXT } from "@/lib/store";

/**
 * G1095: os textos de /torneios que falam do horário. "todos os dias" sai de 26/12 até 01/01
 * (openEveryDay, G1064), porque a loja fecha em 31/12 e 01/01. O horário de cada dia não muda.
 * G1102: em 25/12 a frase também sai, e entra o aviso do Natal.
 */
export function torneiosDescription(today: string = storeToday()): string {
  const note = christmasDay(today) ? ` ${christmasClosedNote(today)}` : "";
  return `A Collecta recebe torneios de card games toda semana em Goiânia: torneios com premiação, torneios gratuitos e encontros 4fun para jogar por diversão. Galeria Badra, Setor Oeste, com mesas para jogar${openEveryDay(today) ? " todos os dias" : ""}.${note}`;
}

/**
 * G1095: a resposta do FAQ sobre jogar fora dos torneios, com o aviso do Ano-Novo de 26/12 a 01/01.
 * G1102: em 25/12, com o aviso do Natal (a data sozinha conta como o começo do dia: o texto da
 * retirada a partir de 26/12).
 */
export function playTablesAnswer(today: string = storeToday()): string {
  const note = christmasDay(today) ? christmasClosedNote(today) : newYearClosedNote(today);
  return `Sim. A loja tem mesas para jogar${openEveryDay(today) ? " e abre todos os dias" : ""}: ${STORE_HOURS_TEXT}.${note ? ` ${note}` : ""}`;
}
