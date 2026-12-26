import type { LigaInput, ListingInput, TradeView } from "./api";

// O que a pessoa muda em Anúncios antes de salvar.
// askBRL e cardBRL ficam NaN enquanto o texto do campo não dá para entender. askText e
// cardText guardam esse texto, para o campo voltar com ele depois de filtrar a lista.
export interface RowState {
  askBRL: number;
  askText?: string;
  listed: boolean;
  imageURL: string;
  featured: boolean;
  ligaListed: boolean;
  cardBRL: number;
  cardText?: string;
  shipsFrom: string;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function savedRow(t: TradeView): RowState {
  return {
    askBRL: t.askBRL ?? 0,
    listed: Boolean(t.listed),
    imageURL: t.imageURL ?? "",
    featured: Boolean(t.featured),
    ligaListed: Boolean(t.ligaListed),
    cardBRL: t.cardBRL ?? 0,
    shipsFrom: t.shipsFrom ?? "",
  };
}

// patchRow muda uma linha do rascunho. As outras linhas ficam com o mesmo objeto, e é isso
// que deixa a linha memorizada de Anúncios sem redesenhar (G1232).
export function patchRow(
  rows: Record<string, RowState>,
  id: string,
  next: Partial<RowState>,
): Record<string, RowState> {
  return { ...rows, [id]: { ...rows[id], ...next } };
}

export function listingChanged(t: TradeView, r: RowState | undefined): boolean {
  if (!r) {
    return false;
  }
  return (
    round2(r.askBRL) !== round2(t.askBRL ?? 0) ||
    r.listed !== Boolean(t.listed) ||
    r.imageURL !== (t.imageURL ?? "") ||
    r.featured !== Boolean(t.featured) ||
    round2(r.cardBRL) !== round2(t.cardBRL ?? 0) ||
    r.shipsFrom !== (t.shipsFrom ?? "")
  );
}

export function ligaChanged(t: TradeView, r: RowState | undefined): boolean {
  return Boolean(r?.ligaListed) !== Boolean(t.ligaListed);
}

// withWritten põe no estoque lido o que acabou de ser gravado. O que a pessoa digitou
// enquanto gravava continua diferente dele: segue como mudança sem salvar.
export function withWritten(trades: TradeView[], written: (ListingInput | LigaInput)[]): TradeView[] {
  const byID = new Map(written.map((w) => [w.id, w]));
  return trades.map((t) => ({ ...t, ...byID.get(t.id) }));
}

// rowsAfterRead monta as linhas do estoque relido. Quem tinha mudança sem salvar fica
// com ela; o resto mostra o que o servidor tem. before é o estoque que a tela mostrava.
export function rowsAfterRead(
  trades: TradeView[],
  before: TradeView[],
  rows: Record<string, RowState>,
): Record<string, RowState> {
  const old = new Map(before.map((t) => [t.id, t]));
  const next: Record<string, RowState> = {};
  for (const t of trades) {
    if (t.realized) {
      continue;
    }
    const was = old.get(t.id);
    const row = rows[t.id];
    next[t.id] = was && row && (listingChanged(was, row) || ligaChanged(was, row)) ? row : savedRow(t);
  }
  return next;
}
