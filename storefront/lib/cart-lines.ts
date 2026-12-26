import { cardName } from "@/lib/card-name";
import type { Accessory, CartLine, KitOffer, Sealed, Single } from "@/lib/types";

export const STORE_SELLER = "Collecta Oficial";

export function singleToCartLine(item: Single): Omit<CartLine, "qty"> {
  return {
    slug: item.slug,
    sku: item.sku,
    kind: "single",
    name: item.name,
    title: cardName(item),
    meta: [item.set, item.number, item.variant, item.condition].filter(Boolean).join(" · "),
    seller: STORE_SELLER,
    price: item.price,
    cardPrice: item.cardPrice,
    stock: item.qty,
    imageURL: item.imageURL,
  };
}

export function sealedToCartLine(item: Sealed | Accessory, stock: number): Omit<CartLine, "qty"> {
  return {
    slug: item.slug,
    sku: item.sku,
    kind: item.kind,
    name: item.name,
    meta: [...new Set([item.set, item.meta].filter(Boolean))].join(" · "),
    seller: STORE_SELLER,
    price: item.price,
    cardPrice: item.cardPrice,
    shipsFrom: item.shipsFrom,
    stock,
    imageURL: item.imageURL,
  };
}

export function kitLabel(units: number): string {
  return `Kit ${units} un`;
}

/**
 * "{nome} · Kit 6 un". G1318: o booster renomeado diz "avulso (1 pacote)" (lib/sealed-names.ts);
 * no kit isso sai, senão o Kit 6 diria 1 pacote.
 */
export function kitName(name: string, units: number): string {
  return `${kitBaseName(name)} · ${kitLabel(units)}`;
}

export function kitBaseName(name: string): string {
  return name.replace(/\s+avulso\s+\(1 pacote\)$/i, "");
}

export function kitStock(stock: number, units: number): number {
  return Math.floor(stock / units);
}

export function kitToCartLine(
  item: Sealed | Accessory,
  kit: KitOffer,
  stock: number,
): Omit<CartLine, "qty"> {
  const base = sealedToCartLine(item, kitStock(stock, kit.units));
  return {
    ...base,
    sku: kit.sku,
    name: kitName(item.name, kit.units),
    meta: [base.meta, kitLabel(kit.units)].filter(Boolean).join(" · "),
    price: kit.price,
    cardPrice: kit.cardPrice,
  };
}
