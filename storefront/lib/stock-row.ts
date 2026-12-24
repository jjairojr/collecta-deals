import type { Sealed } from "@/lib/types";

// Lote 292 (G891): a fileira "EM ESTOQUE AGORA" do celular, logo abaixo do H1 de /pokemon-tcg e
// /cartinhas-pokemon. Só entra o que tem estoque e não é pré-venda. Primeiro os em português, depois
// os outros, e dentro de cada grupo a ordem de hoje (destaque primeiro, depois a do catálogo). O
// sort é estável, então o destaque marcado pela loja continua valendo dentro de cada grupo.
export const STOCK_ROW_MAX = 6;

export function inStockNow(list: Sealed[]): Sealed[] {
  return list.filter((s) => !s.soldOut && !s.shipsFrom);
}

export function stockRowItems(list: Sealed[], max = STOCK_ROW_MAX): Sealed[] {
  const featuredFirst = [...inStockNow(list)].sort(
    (a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)),
  );
  const pt = (s: Sealed) => (s.language === "Português" ? 0 : 1);
  return featuredFirst.sort((a, b) => pt(a) - pt(b)).slice(0, max);
}
