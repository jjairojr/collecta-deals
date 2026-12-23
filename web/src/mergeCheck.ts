import { kindOf, productKey } from "./stockView";
import type { Listed } from "./stockView";

// G1014: o que a tela diz antes de juntar lotes. Selado e acessório só se juntam
// com lotes do mesmo produto, pela mesma chave do servidor (internal/trades/sku.go),
// que também recusa. Carta junta como antes, mesmo de número, versão ou estado
// diferente: juntar versões é escolha do dono, e a tela só avisa.
export type MergeCheck = "ok" | "differentCards" | "differentProducts";

type Part = Pick<Listed, "kind" | "name" | "number" | "variant" | "condition">;

// Dentro de um pedido de juntar o jogo é um só, e o estoque nem sempre traz o
// jogo no lote: a chave fica sem ele.
const keyOf = (t: Part) => productKey({ ...t, game: "" });

export function mergeCheck(parts: readonly Part[]): MergeCheck {
  if (parts.length < 2) {
    return "ok";
  }
  const keys = new Set(parts.map(keyOf));
  if (keys.size === 1) {
    return "ok";
  }
  const guarded = parts.some((t) => kindOf(t) !== "single");
  return guarded ? "differentProducts" : "differentCards";
}

export const MERGE_PRODUCTS_REFUSED = "Lotes de produtos diferentes não se juntam. Selecione só lotes do mesmo produto.";
export const MERGE_CARDS_WARNING = "Atenção: você selecionou cartas diferentes (número, versão ou estado). Elas virarão uma linha só.";

// O aviso do servidor quando o lote juntou, mas o frete do pedido não foi redividido.
export function mergeWarning(result: { warning?: string } | null | undefined): string {
  return result?.warning?.trim() ?? "";
}
