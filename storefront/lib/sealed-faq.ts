import { brl } from "@/lib/format";
import {
  boosterDealHeadline,
  FREE_OPTION,
  freeShippingProductSentence,
  freeShippingSentence,
} from "@/lib/free-shipping";
import { MAX_INSTALLMENTS, SEM_JUROS } from "@/lib/payment";
import { preorderAnswer } from "@/lib/preorder";
import { contentsOf, releaseLabel, type SealedCollection, type SealedShelf } from "@/lib/sealed-guide";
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

function contentsFaq(items: Sealed[]): FaqItem[] {
  return items.flatMap((s) => {
    const contents = contentsOf(s);
    return contents ? [{ q: `O que vem no ${s.headline ?? s.name}?`, a: contents }] : [];
  });
}

export function collectionFaq(collection: SealedCollection, items: Sealed[]): FaqItem[] {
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
  return [...out, ...contentsFaq(items), SEALED_ORIGINAL, SEALED_SHIPPING];
}

export function shelfPriceFaq(shelf: SealedShelf, items: Sealed[]): FaqItem {
  return {
    q: `Quanto custa ${shelf.name} na Collecta?`,
    a: `${items.map(priceLine).join("; ")}. Preços atualizados com o estoque do site.`,
  };
}

/** The shipping answer, with the free shipping rule when the server has one (no ceiling since
 * lote 163). With a price it is the answer of that product's page, "(valor no Pix)" included. */
export function sealedShipping(minBRL: number, priceCents?: number, boosterQty = 0): FaqItem {
  const free = minBRL > 0;
  const sentence = priceCents === undefined ? freeShippingSentence : freeShippingProductSentence;
  // Only on the booster of the other rule (freeShippingSKU): alone it is not free.
  const booster =
    boosterQty > 0 ? ` ${boosterDealHeadline(boosterQty)} ${FREE_OPTION}: vale com ${boosterQty} deste booster, avulsos ou em kit.` : "";
  return free || booster
    ? { ...SEALED_SHIPPING, a: `${SEALED_SHIPPING.a}${free ? ` Tem ${sentence(minBRL)}.` : ""}${booster}` }
    : SEALED_SHIPPING;
}

/** The general selado FAQ with the shipping answer of the selado page (with the free shipping rule
 * when the server has one). The home, /selado, /selado/[jogo] and llms-full use it, so the
 * "Como é o envio dos selados?" answer is the same in all four (lote 167, G538). */
export function sealedGeneral(minBRL: number): FaqItem[] {
  return SEALED_GENERAL.map((f) => (f === SEALED_SHIPPING ? sealedShipping(minBRL) : f));
}

export function productFaq(
  item: Sealed,
  collection: SealedCollection | undefined,
  freeShippingMinBRL = 0,
  boosterQty = 0,
): FaqItem[] {
  const out: FaqItem[] = [];
  if (!item.soldOut) {
    out.push({ q: `Quanto custa o ${item.headline ?? item.name}?`, a: `${priceLine(item)}, na Collecta.` });
  }
  out.push(...contentsFaq([item]));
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
  return [...out, ...SEALED_GENERAL.map((f) => (f === SEALED_SHIPPING ? sealedShipping(freeShippingMinBRL, item.price, boosterQty) : f))];
}
