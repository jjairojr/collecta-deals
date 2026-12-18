// Contas da tela Cofres (lote 258), sem React, para os testes.

export interface VaultLike {
  name: string;
  place: string;
  daysKept: number;
  warning?: number;
  overdue?: boolean;
  orders?: { number: number; lines: { name: string }[] }[];
}

// Filtro por local: "" mostra todos; noPlace mostra os cofres ainda sem local;
// onlyOverdue mostra só os que passaram da data limite.
export const noPlace = "\u0000sem-local";
export const onlyOverdue = "\u0000vencidos";

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();

// places são os locais em uso, sem repetir (a mesma gaveta escrita com outra caixa conta uma vez).
export function places(list: VaultLike[]): string[] {
  const seen = new Map<string, string>();
  for (const v of list) {
    const p = v.place.trim();
    if (p && !seen.has(fold(p))) {
      seen.set(fold(p), p);
    }
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b, "pt-BR"));
}

export function byPlace<T extends VaultLike>(list: T[], place: string): T[] {
  if (place === "") {
    return list;
  }
  if (place === noPlace) {
    return list.filter((v) => !v.place.trim());
  }
  if (place === onlyOverdue) {
    return list.filter((v) => v.overdue);
  }
  return list.filter((v) => fold(v.place) === fold(place));
}

// Busca pelo cliente, pelo local, pelo nome da carta ou do selado e pelo número do
// pedido ("#123" ou "123").
export function byText<T extends VaultLike>(list: T[], text: string): T[] {
  const q = fold(text);
  if (!q) {
    return list;
  }
  return list.filter((v) => {
    const words = [v.name, v.place];
    for (const o of v.orders ?? []) {
      words.push(`#${o.number}`, ...o.lines.map((l) => l.name));
    }
    return words.some((w) => fold(w).includes(q));
  });
}

// warn é o primeiro aviso (âmbar); late é o último antes de vencer (rosa).
export type VaultTone = "overdue" | "late" | "warn" | "ok";

export function toneOf(v: Pick<VaultLike, "warning" | "overdue">, warnDays: number[] = []): VaultTone {
  if (v.overdue) {
    return "overdue";
  }
  if (!v.warning) {
    return "ok";
  }
  return warnDays.length > 1 && v.warning >= Math.max(...warnDays) ? "late" : "warn";
}

// badgeText é o selo do aviso: quanto falta, não o dia do aviso.
export function badgeText(v: Pick<VaultLike, "daysKept" | "overdue">, keepDays: number): string {
  if (v.overdue) {
    return "Vencido";
  }
  const left = Math.max(0, keepDays - v.daysKept);
  return left === 0 ? "Vence hoje" : left === 1 ? "Falta 1 dia" : `Faltam ${left} dias`;
}

// deadlineText é o prazo como a tela mostra: dias guardados e o que falta (ou passou).
export function deadlineText(v: Pick<VaultLike, "daysKept" | "overdue">, keepDays: number): string {
  const kept = `${v.daysKept} ${v.daysKept === 1 ? "dia" : "dias"} guardado`;
  if (keepDays <= 0) {
    return kept;
  }
  if (v.overdue) {
    const late = Math.max(1, v.daysKept - keepDays);
    return `${kept} · venceu há ${late} ${late === 1 ? "dia" : "dias"}`;
  }
  const left = Math.max(0, keepDays - v.daysKept);
  return `${kept} · faltam ${left} ${left === 1 ? "dia" : "dias"}`;
}

// warningText é o aviso de 45 e 55 dias, só na tela.
export function warningText(v: Pick<VaultLike, "warning" | "overdue">, keepDays: number): string | null {
  if (v.overdue) {
    return "Prazo vencido: combinar com o cliente";
  }
  if (!v.warning) {
    return null;
  }
  return `Passou de ${v.warning} dias (prazo de ${keepDays})`;
}

export const maxPlace = 120;

// cleanPlace é o local como o servidor grava: espaços juntados, no máximo 120 letras.
export function cleanPlace(text: string): string {
  return text.split(/\s+/).filter(Boolean).join(" ");
}
