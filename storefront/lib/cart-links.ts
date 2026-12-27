import { GAME_NAMES } from "@/lib/games";
import { sealedCartName } from "@/lib/sealed-names";
import { setPath, setsOf } from "@/lib/sets";
import type { CartLine, Single } from "@/lib/types";

/** G1162: o nome da linha do carrinho e do aviso de adicionado. Linha antiga, sem o nome limpo, fica com o do cadastro. */
export function lineTitle(line: Pick<CartLine, "kind" | "slug" | "name" | "title">): string {
  return line.title || lineName(line);
}

/** G1345: o nome do selado renomeado sai curto no carrinho e na revisão (lib/sealed-names.ts). */
export function lineName(line: Pick<CartLine, "kind" | "slug" | "name">): string {
  return (line.kind === "sealed" && sealedCartName(line.slug, line.name)) || line.name;
}

/** G1158: a página do item da linha do carrinho (a do kit é a do selado). */
export function lineHref(line: Pick<CartLine, "kind" | "slug">): string {
  if (line.kind === "single") {
    return `/carta/${line.slug}`;
  }
  return line.kind === "accessory" ? `/acessorio/${line.slug}` : `/selado/${line.slug}`;
}

/**
 * G1158: as coleções que abrem agora, pela mesma conta da página da coleção (setsOf nas cartas
 * à venda). O carrinho só leva a uma delas, para o "Continuar comprando ›" nunca dar 404.
 */
export function openSetPaths(singles: Single[]): string[] {
  return [...new Set(singles.map((s) => s.game))].flatMap((game) => setsOf(singles, game).map((s) => setPath(game, s.code)));
}

/**
 * G1158: o "Continuar comprando ›" junto do que falta para o frete grátis. Vai à coleção da
 * última carta do carrinho que ainda abre (a sigla é o 1º campo do meta da carta,
 * cart-lines.ts). Sem ela, vai à lista do jogo do último item, nas cartas, nos selados ou nos
 * acessórios, ou à lista das cartas.
 */
export function keepShoppingHref(
  lines: Pick<CartLine, "kind" | "sku" | "meta">[],
  gameBySku: Record<string, string>,
  openSets: string[],
): string {
  for (const line of [...lines].reverse()) {
    const game = gameBySku[line.sku];
    const path = game && line.kind === "single" ? setPath(game, line.meta.split(" · ")[0] ?? "") : "";
    if (path && openSets.includes(path)) {
      return path;
    }
  }
  const last = lines.at(-1);
  const game = last ? gameBySku[last.sku] : undefined;
  const known = game !== undefined && game in GAME_NAMES;
  if (last?.kind === "accessory") {
    return "/acessorios";
  }
  if (last && last.kind !== "single") {
    return known ? `/selado/${game}` : "/selado";
  }
  return known ? `/singles/${game}` : "/singles";
}
