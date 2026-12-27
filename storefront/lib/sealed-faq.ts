import { brl } from "@/lib/format";
import { freeShippingRule } from "@/lib/free-shipping";
import { MAX_INSTALLMENTS, SEM_JUROS } from "@/lib/payment";
import { preorderAnswer } from "@/lib/preorder";
import { contentsOf, extraFaqOf, releaseLabel, type SealedCollection, type SealedShelf } from "@/lib/sealed-guide";
import type { FaqItem } from "@/lib/seo";
import type { Sealed } from "@/lib/types";

function priceLine(s: Sealed): string {
  const card = s.cardPrice !== undefined ? ` (${brl(s.cardPrice)} no cartão)` : "";
  return `${s.headline ?? s.name}: ${brl(s.price)} no Pix${card}`;
}

export const SEALED_ORIGINAL: FaqItem = {
  q: "Os produtos selados são originais?",
  a: "Sim. Só vendemos produto oficial com lacre de fábrica. Os selados de Pokémon em português são os distribuídos pela Copag no Brasil, e os importados (inglês, japonês e chinês) chegam lacrados de origem. Cada caixa é conferida antes do envio.",
};

export const SEALED_LANGUAGES: FaqItem = {
  q: "Qual a diferença entre selado em português, inglês, japonês e chinês?",
  a: "O jogo é o mesmo, muda o idioma impresso nas cartas e, às vezes, a linha de produtos: os GEM Pack, por exemplo, só existem em chinês. Português e inglês são os mais usados para jogar no Brasil; japonês e chinês são procurados por colecionadores.",
};

export const SEALED_SHIPPING: FaqItem = {
  q: "Como é o envio dos selados?",
  a: `Embalagem reforçada e envio para todo o Brasil com código de rastreio. Em Goiânia você retira na loja física sem pagar frete.`,
};

export const SEALED_PAYMENT: FaqItem = {
  q: "Como pagar?",
  a: `Pix ou cartão pelo Mercado Pago, direto no checkout do site. No cartão, em até ${MAX_INSTALLMENTS}x${SEM_JUROS}, sempre sobre o preço no cartão.`,
};

export const SEALED_GENERAL: FaqItem[] = [SEALED_ORIGINAL, SEALED_LANGUAGES, SEALED_SHIPPING, SEALED_PAYMENT];

/** G324: Copag e GEM Pack são de Pokémon. Nos outros jogos, só o que vale para todo selado. */
export const SEALED_ORIGINAL_OTHER: FaqItem = {
  q: SEALED_ORIGINAL.q,
  a: "Sim. Só vendemos produto oficial com lacre de fábrica. Cada caixa é conferida antes do envio.",
};

/** Sem jogo (as páginas de todos os jogos) ou em Pokémon, a resposta de sempre. */
function isPokemonOrAll(game?: string): boolean {
  return !game || game === "pokemon";
}

/** "Os produtos selados são originais?" do jogo da página. */
export function sealedOriginal(game?: string): FaqItem {
  return isPokemonOrAll(game) ? SEALED_ORIGINAL : SEALED_ORIGINAL_OTHER;
}

/** O FAQ geral do jogo, com o envio do servidor. Fora de Pokémon, sem a resposta dos idiomas. */
function generalFor(minBRL: number, game?: string): FaqItem[] {
  const list = isPokemonOrAll(game) ? SEALED_GENERAL : SEALED_GENERAL.filter((f) => f !== SEALED_LANGUAGES);
  return list.map((f) => (f === SEALED_SHIPPING ? sealedShipping(minBRL) : f === SEALED_ORIGINAL ? sealedOriginal(game) : f));
}

function contentsFaq(items: Sealed[]): FaqItem[] {
  return items.flatMap((s) => {
    const contents = contentsOf(s);
    return contents ? [{ q: `O que vem no ${s.headline ?? s.name}?`, a: contents }] : [];
  });
}

export function collectionFaq(collection: SealedCollection, items: Sealed[], freeShippingMinBRL = 0): FaqItem[] {
  const out: FaqItem[] = [
    {
      q: `Quanto custam os produtos de ${collection.short} na Collecta?`,
      a: `${items.map(priceLine).join("; ")}. Preços atualizados com o estoque do site.`,
    },
  ];
  if (collection.released) {
    out.push({
      q: `Quando foi lançada ${collection.short}?`,
      a: `${collection.name} foi lançada em ${releaseLabel(collection.released)}${collection.nameEN && collection.nameEN !== collection.short ? `; em inglês, a coleção se chama ${collection.nameEN}` : ""}.`,
    });
  }
  return [...out, ...contentsFaq(items), sealedOriginal(collection.game), sealedShipping(freeShippingMinBRL)];
}

export function shelfPriceFaq(shelf: SealedShelf, items: Sealed[]): FaqItem {
  return {
    q: `Quanto custa ${shelf.name} na Collecta?`,
    a: `${items.map(priceLine).join("; ")}. Preços atualizados com o estoque do site.`,
  };
}

/** The shipping answer, with the one free shipping rule when the server has one (lote 167,
 * G547): the same text on every page (home, /selado, games, collections, accessories,
 * products, hubs, llms-full). Nothing about boosters (G548). */
export function sealedShipping(minBRL: number): FaqItem {
  return minBRL > 0 ? { ...SEALED_SHIPPING, a: `${SEALED_SHIPPING.a} ${freeShippingRule(minBRL)}` } : SEALED_SHIPPING;
}

/** The general selado FAQ (G324: of the game, when there is one) with the shipping answer of the selado page (with the free shipping rule
 * when the server has one). The home, /selado, /selado/[jogo] and llms-full use it, so the
 * "Como é o envio dos selados?" answer is the same in all four (lote 167, G538). */
export function sealedGeneral(minBRL: number, game?: string): FaqItem[] {
  return generalFor(minBRL, game);
}

export function productFaq(
  item: Sealed,
  collection: SealedCollection | undefined,
  freeShippingMinBRL = 0,
): FaqItem[] {
  const out: FaqItem[] = [];
  if (!item.soldOut) {
    out.push({ q: `Quanto custa o ${item.headline ?? item.name}?`, a: `${priceLine(item)}, na Collecta.` });
  }
  // G1221: as perguntas próprias do produto vêm logo depois de "O que vem no ...".
  out.push(...contentsFaq([item]), ...extraFaqOf(item));
  if (item.shipsFrom) {
    out.push({
      q: "Quando a pré-venda é enviada?",
      a: preorderAnswer({ ...item, shipsFrom: item.shipsFrom }),
    });
  }
  if (collection?.released) {
    out.push({
      q: `Quando foi lançada ${collection.short}?`,
      a: `${collection.name} foi lançada em ${releaseLabel(collection.released)}.`,
    });
  }
  return [...out, ...generalFor(freeShippingMinBRL, item.game)];
}
