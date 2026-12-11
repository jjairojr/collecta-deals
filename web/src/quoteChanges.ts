import type { Quote, QuoteItem } from "./api";

type Draft = Pick<Quote, "name" | "pct" | "market" | "items">;

// Só o que a pessoa muda. O link da Liga e o código do produto a tela completa sozinha.
function sameItem(a: QuoteItem, b: QuoteItem): boolean {
  return a.qty === b.qty && Object.is(a.unitBRL, b.unitBRL) && Object.is(a.pct ?? 0, b.pct ?? 0);
}

// Quantas mudanças o orçamento aberto tem em relação ao gravado. Mexer e voltar ao que
// era dá zero.
export function quoteChanges(saved: Draft, now: Draft): number {
  const left = [...saved.items];
  let changes = 0;
  for (const it of now.items) {
    const at = left.findIndex((s) => s.number === it.number && s.name === it.name);
    if (at < 0) {
      changes += 1;
      continue;
    }
    if (!sameItem(left[at], it)) {
      changes += 1;
    }
    left.splice(at, 1);
  }
  changes += left.length;
  if (saved.name !== now.name) {
    changes += 1;
  }
  if (!Object.is(saved.pct, now.pct)) {
    changes += 1;
  }
  if (saved.market !== now.market) {
    changes += 1;
  }
  return changes;
}
