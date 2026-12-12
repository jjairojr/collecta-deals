import { shipsFromLabel as dayMonth, storeToday } from "@/lib/preorder";

/**
 * Torneios e encontros da loja, um por linha. Só entra aqui horário confirmado pelo Jairo;
 * tirar ou trocar um é mexer só na linha dele. Dois jeitos:
 *   { date: "AAAA-MM-DD", name, detail }                      um dia só; some no dia seguinte
 *   { weekday: 0 a 6 (0 é domingo), name, detail, except }    toda semana; `except` lista os
 *                                                             dias "AAAA-MM-DD" em que não tem
 */
export type StoreEvent = { name: string; detail: string } & (
  | { date: string }
  | { weekday: number; except?: string[] }
);

export const EVENTS: StoreEvent[] = [
  { date: "2026-12-13", name: "One Piece", detail: "10h. Grátis. Na loja, Galeria Badra, Setor Oeste." },
  { date: "2026-12-13", name: "Pokémon", detail: "Inscrições às 14h, primeira rodada às 15h. R$ 15. Na loja, Galeria Badra, Setor Oeste." },
];

/** Uma linha do quadro de /torneios. */
export interface EventLine {
  when: string;
  name: string;
  detail: string;
  weekly: boolean;
}

const DAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

/** O dia da semana de "AAAA-MM-DD", 0 para domingo. */
function weekdayOf(date: string): number {
  return new Date(`${date}T12:00:00Z`).getUTCDay();
}

function everyWeek(weekday: number): string {
  const day = DAYS[weekday].toLowerCase();
  return `${weekday === 0 || weekday === 6 ? "Todo" : "Toda"} ${day}`;
}

/** "10h" → "10h. Não tem em 20/12 e 27/12.", só com os dias que ainda não passaram. */
function withSkipped(detail: string, except: string[], today: string): string {
  const days = except.filter((d) => d >= today).sort().map(dayMonth);
  if (days.length === 0) {
    return detail;
  }
  const list = days.length === 1 ? days[0] : `${days.slice(0, -1).join(", ")} e ${days.at(-1)}`;
  return `${detail.replace(/\.$/, "")}. Não tem em ${list}.`;
}

/** O que ainda vai acontecer: primeiro os dias marcados, por data, depois os de toda semana. */
export function eventLines(today: string = storeToday(), events: StoreEvent[] = EVENTS): EventLine[] {
  const dated = events
    .flatMap((e) => ("date" in e && e.date >= today ? [e] : []))
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((e) => ({ when: `${DAYS[weekdayOf(e.date)]}, ${dayMonth(e.date)}`, name: e.name, detail: e.detail, weekly: false }));
  const weekly = events
    .flatMap((e) => ("weekday" in e ? [e] : []))
    .map((e) => ({ when: everyWeek(e.weekday), name: e.name, detail: withSkipped(e.detail, e.except ?? [], today), weekly: true }));
  return [...dated, ...weekly];
}

/** Onde ver a agenda, quando há evento de toda semana no quadro. Só com dia marcado, ou sem nada, é null. */
export function fixedDaysSentence(lines: EventLine[], instagram: string): string | null {
  return lines.some((l) => l.weekly)
    ? `Os dias fixos estão nesta página. Mudança e evento novo saem no Instagram ${instagram}.`
    : null;
}

/** O próximo dia com torneio marcado; `count` diz quantos torneios há nesse dia. */
export type NextDated = EventLine & { count: number };

/** "One Piece", "One Piece e Pokémon", "A, B e C". */
function joinNames(names: string[]): string {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} e ${names.at(-1)}`;
}

/**
 * O próximo dia com torneio marcado, para a faixa do início e o alto de /torneios: o primeiro do
 * quadro, só quando ele tem data. Com mais de um no mesmo dia, o nome junta os jogos, na ordem do
 * quadro ("One Piece e Pokémon"). Sem nenhum, ou com só os de toda semana, é null.
 */
export function nextDated(lines: EventLine[]): NextDated | null {
  const first = lines[0];
  if (!first || first.weekly) {
    return null;
  }
  const sameDay = lines.filter((l) => !l.weekly && l.when === first.when);
  return { ...first, name: joinNames(sameDay.map((l) => l.name)), count: sameDay.length };
}

/** A mensagem pronta do WhatsApp de /torneios: com o torneio do quadro, quando há um com data. */
export function eventWhatsAppText(next: (EventLine & { count?: number }) | null): string {
  if (!next) {
    return "Olá! Quero saber do próximo torneio.";
  }
  const torneio = (next.count ?? 1) > 1 ? "os torneios" : "o torneio";
  return `Olá! Vi no site ${torneio} de ${next.name} de ${next.when.toLowerCase()}. Tenho uma dúvida:`;
}

/**
 * A resposta "A Collecta tem torneios?" do FAQ do início (tela e dados estruturados). Só manda
 * para a página Torneios quando há torneio com data no quadro; sem ele, fala só do Instagram.
 */
export function homeTournamentAnswer(next: EventLine | null, instagram: string): string {
  const base =
    "Sim. Toda semana tem torneio de card games na loja em Goiânia: torneios com premiação, torneios gratuitos e encontros 4fun para jogar por diversão.";
  return next
    ? `${base} Os próximos, com dia e hora, ficam na página Torneios do site e no Instagram ${instagram}.`
    : `${base} A agenda sai no Instagram e pelo WhatsApp.`;
}
