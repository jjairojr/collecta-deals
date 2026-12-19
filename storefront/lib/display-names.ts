import type { Sealed } from "@/lib/types";

// Lote 263 (E269, G764): o nome que o site mostra para o booster 30 Anos JP, com
// "Avulso", "30th" e "M6a". É só de exibição: o nome do catálogo continua igual e
// segue gerando o SKU do carrinho, o feed do Google Shopping, o checkout, o pedido e
// o painel. Vale no <title>, no h1, no cartão das listas e da busca, no nome do
// JSON-LD e no texto do link das páginas vizinhas (G553). Texto aprovado pelo CEO
// em 19/12. O Kit 6 fica de fora.
export const BOOSTER_30_JP_NAME = "Booster Avulso Pokémon 30 Anos Japonês (30th Celebration M6a)";

const SHOWN_NAMES: Record<string, string> = {
  "pokemon-30th-booster-jp": BOOSTER_30_JP_NAME,
};

/** O nome que o h1, o cartão e o JSON-LD mostram. Sem troca, o do catálogo. */
export function shownName(item: Pick<Sealed, "slug" | "name">): string {
  return SHOWN_NAMES[item.slug] ?? item.name;
}

/** O nome do <title> e dos links: a troca, senão o headline, senão o do catálogo. */
export function shownTitle(item: Pick<Sealed, "slug" | "name" | "headline">): string {
  return SHOWN_NAMES[item.slug] ?? item.headline ?? item.name;
}
