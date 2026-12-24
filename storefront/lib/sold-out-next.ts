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
 * Carta esgotada. Com outra versão à venda, o botão leva a ela (Y1). Sem versão, VER OUTRAS
 * CARTAS: a primeira grade de cartas da página; sem grade, a lista do jogo.
 */
export function cardNext(
  game: string,
  version: Pick<Single, "slug" | "number" | "condition" | "price"> | undefined,
  firstGrid: string | undefined,
): SoldOutNext {
  if (version) {
    return {
      label: `${version.number} · ${version.condition} · ${brl(version.price)} no Pix ›`,
      href: `/carta/${version.slug}`,
      text: "Esta acabou. Temos outra versão desta carta:",
    };
  }
  return {
    label: "VER OUTRAS CARTAS",
    href: firstGrid ? `#${firstGrid}` : `/singles/${game}`,
    text: "Acabou o nosso estoque. Veja outras cartas, ou pergunte no WhatsApp se vai chegar de novo.",
  };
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
