// Contas da tela Avaliações (lote 257), sem React, para os testes.

export interface StarsOnly {
  stars: number;
  seen?: boolean;
  reply?: unknown;
  hidden?: unknown;
}

// A nota mais alta que acende o contador do menu.
export const lowStars = 3;

export function isLow(r: StarsOnly): boolean {
  return r.stars >= 1 && r.stars <= lowStars;
}

// Quantas avaliações há em cada nota, de 5 para 1.
export function starCounts(list: StarsOnly[]): Record<1 | 2 | 3 | 4 | 5, number> {
  const out = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const r of list) {
    if (r.stars >= 1 && r.stars <= 5) {
      out[r.stars as 1 | 2 | 3 | 4 | 5] += 1;
    }
  }
  return out;
}

// Sem resposta: no site e ainda sem a resposta da loja. A oculta não entra.
export function isUnanswered(r: StarsOnly): boolean {
  return !r.hidden && !r.reply;
}

// Os filtros da tela: todas, sem resposta, nota 1 a 3, ocultas, ou uma nota de 1 a 5.
export type ReviewFilter = "all" | "unanswered" | "low" | "hidden" | 1 | 2 | 3 | 4 | 5;

export function byFilter<T extends StarsOnly>(list: T[], f: ReviewFilter): T[] {
  switch (f) {
    case "all":
      return list;
    case "unanswered":
      return list.filter(isUnanswered);
    case "low":
      return list.filter(isLow);
    case "hidden":
      return list.filter((r) => !!r.hidden);
    default:
      return list.filter((r) => r.stars === f);
  }
}

export interface ReviewTotals {
  unanswered: number;
  low: number;
  lowUnanswered: number;
  hidden: number;
}

// Os números dos cartões e dos filtros.
export function reviewTotals(list: StarsOnly[]): ReviewTotals {
  const out = { unanswered: 0, low: 0, lowUnanswered: 0, hidden: 0 };
  for (const r of list) {
    if (r.hidden) {
      out.hidden += 1;
    }
    if (isLow(r)) {
      out.low += 1;
    }
    if (isUnanswered(r)) {
      out.unanswered += 1;
      if (isLow(r)) {
        out.lowUnanswered += 1;
      }
    }
  }
  return out;
}

// "4,6 de 5" para o cartão; sem avaliação, um traço.
export function averageValue(average: number, count: number): string {
  if (count === 0) {
    return "—";
  }
  return `${average.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} de 5`;
}

export function countText(count: number): string {
  return `${count} ${count === 1 ? "avaliação" : "avaliações"}`;
}

// stars null: todas.
export function byStars<T extends StarsOnly>(list: T[], stars: number | null): T[] {
  return stars === null ? list : list.filter((r) => r.stars === stars);
}

export function starText(stars: number): string {
  const n = Math.max(0, Math.min(5, Math.round(stars)));
  return "★".repeat(n) + "☆".repeat(5 - n);
}

export function averageText(average: number, count: number): string {
  if (count === 0) {
    return "Nenhuma avaliação ainda";
  }
  return `${averageValue(average, count)} · ${countText(count)}`;
}
