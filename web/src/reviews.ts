// Contas da tela Avaliações (lote 257), sem React, para os testes.

export interface StarsOnly {
  stars: number;
  seen?: boolean;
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
  const avg = average.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `${avg} de 5 · ${count} ${count === 1 ? "avaliação" : "avaliações"}`;
}
