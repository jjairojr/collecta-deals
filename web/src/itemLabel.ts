import type { PurchaseItem } from "./api";
import { languageName, withLanguage } from "./sameProduct";
import { kindOf } from "./stockView";

const NAME_MAX = 52;
const HALF = NAME_MAX / 2;

// shortName corta no meio, entre palavras: produtos parecidos costumam mudar no começo
// ("Triplo") ou no fim.
export function shortName(name: string): string {
  if (name.length <= NAME_MAX) {
    return name;
  }
  const start = name.slice(0, HALF + 1).replace(/(\S)\s+\S*$/, "$1").slice(0, HALF);
  const end = name.slice(-HALF - 1).replace(/^\S*\s+(?=\S)/, "").slice(-HALF);
  return `${start} … ${end}`;
}

// itemTraits é o que separa dois itens de mesmo nome. O que falta no item fica de fora.
export function itemTraits(item: Pick<PurchaseItem, "name" | "number" | "set" | "variant" | "condition" | "kind">): string {
  const kind = kindOf(item);
  const single = kind === "single";
  return [
    item.number,
    single ? item.set : "",
    single ? withLanguage(kind, item.variant ?? "", "") : item.variant,
    languageName(kind, single ? (item.variant ?? "") : item.name),
    item.condition,
  ]
    .filter(Boolean)
    .join(" · ");
}

// soldTraits é o que a linha da venda diz depois do nome da carta. Selado e acessório já
// trazem tudo no nome.
export function soldTraits(item: Pick<PurchaseItem, "kind" | "number" | "variant">): string {
  return kindOf(item) === "single" ? [item.number, item.variant].filter(Boolean).join(" ") : "";
}
