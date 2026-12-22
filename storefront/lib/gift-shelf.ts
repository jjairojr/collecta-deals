import { brl } from "@/lib/format";
import { contentsOf } from "@/lib/sealed-guide";
import type { Sealed } from "@/lib/types";

/**
 * Lote 275 (E321): o bloco "Presente de" no alto do hub, com 2 produtos do estoque. O preço vem
 * do sistema; o estoque não aparece em número. Item esgotado ou em pré-venda não entra; sem
 * nenhum, o bloco some. De 25/12 em diante some também, pela showGiftPickup do lote 274.
 */
export const GIFT_SHELF_LINE = "Retire na loja em Goiânia até 24/12 às 20h.";

/** Um produto do bloco: o nome curto que aparece e como achá-lo pelo nome no estoque. */
export interface GiftPick {
  label: string;
  match: RegExp;
}

/** Uma linha do bloco: nome curto, link e a linha de baixo (pacotes, quando há, e o preço no Pix). */
export interface GiftShelfItem {
  label: string;
  href: string;
  detail: string;
}

/** Quantos pacotes a caixa traz, pelo texto de "O que vem" ("24 pacotes com…"). Só de 2 para cima. */
function packsOf(p: Sealed): number | undefined {
  const n = Number(contentsOf(p)?.match(/^(\d+) pacotes\b/)?.[1]);
  return n > 1 ? n : undefined;
}

export function giftShelfItems(picks: GiftPick[], sealed: Sealed[]): GiftShelfItem[] {
  return picks.flatMap((pick) => {
    const p = sealed.find((s) => pick.match.test(s.name) && !s.soldOut && !s.shipsFrom);
    if (!p) {
      return [];
    }
    const packs = packsOf(p);
    return [
      {
        label: pick.label,
        href: `/selado/${p.slug}`,
        detail: `${packs ? `${packs} pacotes · ` : ""}${brl(p.price)} no Pix`,
      },
    ];
  });
}
