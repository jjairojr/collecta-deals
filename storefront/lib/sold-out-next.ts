import { brl } from "@/lib/format";
import type { Single } from "@/lib/types";

// Lote 247, item 1 (G746, G516): o esgotado ganha um botão de compra antes do WhatsApp.
// Rótulo, destino e frase da tabela do design.md ("Becos sem saída no celular", item 4) e
// do Y1 (carta com outra versão). O WhatsApp não muda: rótulo, link e mensagem.

export interface SoldOutNext {
  /** O rótulo do botão, em maiúsculas. */
  label: string;
  href: string;
  /** A frase da caixa, no lugar de "Acabou o nosso estoque...". */
  text: string;
}

/** Âncora da grade "Mais produtos de…" do selado. */
export const MORE_SEALED_ID = "mais-produtos";

/** Y1: a versão à venda da mesma carta, a mais barata primeiro. */
export function otherVersion<T extends Pick<Single, "price" | "qty" | "soldOut">>(versions: T[]): T | undefined {
  return versions.filter((v) => !v.soldOut && v.qty > 0).sort((a, b) => a.price - b.price)[0];
}

/**
 * G1020: a lista de cartas que não vem vazia. A do jogo, se ele tem carta à venda; senão,
 * a de todos os jogos; sem carta nenhuma à venda, nada (undefined).
 */
export function cardsListPath(game: string, live: Pick<Single, "game">[]): string | undefined {
  if (live.some((s) => s.game === game)) {
    return `/singles/${game}`;
  }
  return live.length > 0 ? "/singles" : undefined;
}

/**
 * Carta esgotada. Com outra versão à venda, o botão leva a ela (Y1). Sem versão, VER OUTRAS
 * CARTAS: a primeira grade de cartas da página; sem grade, a lista de cartas (cardsListPath).
 * G1020: sem lista com carta, não há botão, e a caixa fica como antes (só o WhatsApp).
 */
export function cardNext(
  version: Pick<Single, "slug" | "number" | "condition" | "price"> | undefined,
  firstGrid: string | undefined,
  list: string | undefined,
): SoldOutNext | undefined {
  if (version) {
    return {
      label: `${version.number} · ${version.condition} · ${brl(version.price)} no Pix ›`,
      href: `/carta/${version.slug}`,
      text: "Esta acabou. Temos outra versão desta carta:",
    };
  }
  const href = firstGrid ? `#${firstGrid}` : list;
  if (!href) {
    return undefined;
  }
  return {
    label: "VER OUTRAS CARTAS",
    href,
    text: "Acabou o nosso estoque. Veja outras cartas, ou pergunte no WhatsApp se vai chegar de novo.",
  };
}

/** G1193: a faixa do alto da carta esgotada, só no celular e no tablet. */
export interface SoldOutBanner {
  /** "OP01-015-RP · NM", como no botão da caixa ESGOTADO. */
  version: string;
  /** O preço no Pix da versão, já formatado. */
  price: string;
  href: string;
}

/**
 * G1193: a mesma versão e o mesmo destino do botão da caixa (cardNext com versão). Sem outra
 * versão à venda, não há faixa.
 */
export function cardBanner(
  version: Pick<Single, "slug" | "number" | "condition" | "price"> | undefined,
): SoldOutBanner | undefined {
  const next = version ? cardNext(version, undefined, undefined) : undefined;
  if (!version || !next) {
    return undefined;
  }
  return { version: `${version.number} · ${version.condition}`, price: brl(version.price), href: next.href };
}

/**
 * Selado esgotado. Com irmão da coleção à venda, a grade "Mais produtos de…" da página.
 * Sem irmão, os selados do jogo; sem selado do jogo, todos os selados.
 */
export function sealedNext(
  game: string,
  others: number,
  collection: string | undefined,
  gameHasSealed: boolean,
): SoldOutNext {
  if (others > 0 && collection) {
    return {
      label: others === 1 ? "VER OUTRO PRODUTO" : "VER OUTROS PRODUTOS",
      href: `#${MORE_SEALED_ID}`,
      text: `Acabou o nosso estoque. Veja o que temos de ${collection}, ou pergunte no WhatsApp se vai chegar de novo.`,
    };
  }
  return {
    label: "VER SELADOS",
    href: gameHasSealed ? `/selado/${game}` : "/selado",
    text: "Acabou o nosso estoque. Veja os outros selados, ou pergunte no WhatsApp se vai chegar de novo.",
  };
}

/** Acessório esgotado: a lista de acessórios, só se houver algum à venda. */
export function accessoryNext(anyInStock: boolean): SoldOutNext | undefined {
  if (!anyInStock) {
    return undefined;
  }
  return {
    label: "VER ACESSORIOS",
    href: "/acessorios",
    text: "Acabou o nosso estoque. Veja os outros acessórios, ou pergunte no WhatsApp se vai chegar de novo.",
  };
}
