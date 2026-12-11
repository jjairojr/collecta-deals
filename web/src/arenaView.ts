import type { ArenaEvent } from "./api";

// O servidor da Arena grava quem fez pelo painel como "dashboard" ou "dashboard:nome". O dado
// fica como está: só a tela troca a palavra.
export function actorLabel(actor: string): string {
  const named = /^dashboard(?::(.+))?$/.exec(actor);
  if (!named) {
    return actor;
  }
  return named[1] ? `painel (${named[1]})` : "painel";
}

function dayKey(iso: string): number {
  const d = new Date(iso);
  return d.getFullYear() * 10_000 + d.getMonth() * 100 + d.getDate();
}

// newestFirst ordena pelo dia do torneio e, no mesmo dia, pelo criado por último. A lista não
// traz a hora da criação, mas o id do servidor (cuid) começa por ela.
export function newestFirst(events: ArenaEvent[]): ArenaEvent[] {
  return [...events].sort((a, b) => dayKey(b.playedAt) - dayKey(a.playedAt) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
}
