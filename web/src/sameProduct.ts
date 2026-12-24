import type { PurchaseItem } from "./api";
import { brl2 } from "./format";
import { hasGtin } from "./gtin";

// O cadastro procura no estoque o produto que a pessoa está digitando. O servidor e o site
// juntam lotes pelo texto exato (internal/trades/sku.go): "PSA10" e "PSA 10" são dois
// produtos. Aqui a comparação é solta, para achar o lote, e o cadastro copia o texto dele.

export type Lang = "pt" | "en" | "jp" | "cn";
export type FormKind = "single" | "sealed" | "accessory";

const LANGS: { id: Lang; label: string; sealed: string; card?: string; codes: string }[] = [
  { id: "pt", label: "Português", sealed: "(PT-BR)", card: "PT", codes: "PT-BR|PT|POR|PORT|BR" },
  { id: "en", label: "Inglês", sealed: "(ING)", card: "EN", codes: "ING|EN" },
  { id: "jp", label: "Japonês", sealed: "(JAP)", card: "JP", codes: "JAP|JPN|JP" },
  { id: "cn", label: "Chinês", sealed: "(CHN)", codes: "CHN|CN" },
];

// No selado a marca vai entre parênteses no nome; na carta, solta na variante.
const tagIn = (kind: FormKind, codes: string) =>
  kind === "single" ? new RegExp(`(^|\\s)\\(?(?:${codes})\\)?(?=\\s|$)`, "gi") : new RegExp(`\\(\\s*(?:${codes})\\s*\\)`, "gi");

// Português em carta só existe em jogo vendido aqui em mais de um idioma (Pokémon).
export function languageOptions(kind: FormKind, multiLang: boolean): { id: Lang; label: string }[] {
  return LANGS.filter((l) => kind === "sealed" || (l.card && (l.id !== "pt" || multiLang)));
}

export function languageOf(kind: FormKind, text: string): Lang | "" {
  return kind === "accessory" ? "" : (LANGS.find((l) => tagIn(kind, l.codes).test(text))?.id ?? "");
}

export function languageName(kind: FormKind, text: string): string {
  const lang = languageOf(kind, text);
  return LANGS.find((l) => l.id === lang)?.label ?? "";
}

function withoutLanguage(kind: FormKind, text: string): string {
  return LANGS.filter((l) => kind !== "single" || l.card)
    .reduce((s, l) => s.replace(tagIn(kind, l.codes), " "), text)
    .replace(/\s+/g, " ")
    .trim();
}

// Troca a marca de idioma do nome (selado) ou da variante (carta); nunca soma duas.
export function withLanguage(kind: FormKind, text: string, lang: Lang | ""): string {
  const bare = withoutLanguage(kind, text);
  const l = LANGS.find((x) => x.id === lang);
  if (!l || kind === "accessory") {
    return bare;
  }
  return kind === "single" ? `${bare} ${l.card ?? ""}`.trim() : `${l.sealed} ${bare}`;
}

export interface Typed {
  kind: FormKind;
  game: string;
  name: string;
  number: string;
  variant: string;
  condition: string;
}

export interface Known {
  id: string;
  // O lote de onde o cadastro copia.
  ref: PurchaseItem;
  units: number;
  askBRL: number;
  cardBRL: number;
  onSite: boolean;
  // O código do lote mais novo que tenha, vendido ou não. Carta não usa.
  gtin: string;
  // A pessoa disse o idioma e o lote não diz.
  noLanguage: boolean;
}

const loose = (s = "") =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[\s\-‐-―]+/g, "");
const exact = (s = "") => s.toLowerCase().split(/\s+/).filter(Boolean).join(" ");
const kindOf = (t: PurchaseItem): FormKind => t.kind ?? "single";
const tagged = (kind: FormKind, t: { name: string; variant?: string }) => (kind === "single" ? (t.variant ?? "") : t.name);

function matches(t: PurchaseItem, typed: Typed): boolean {
  const { kind } = typed;
  if (kindOf(t) !== kind || (kind !== "accessory" && t.game !== typed.game)) {
    return false;
  }
  const mine = languageOf(kind, tagged(kind, typed));
  const theirs = languageOf(kind, tagged(kind, t));
  if (mine && theirs && mine !== theirs) {
    return false;
  }
  if (kind !== "single") {
    return loose(withoutLanguage(kind, t.name)) === loose(withoutLanguage(kind, typed.name));
  }
  // Campo vazio, de um lado ou do outro, não diz que é outra carta.
  const agrees = (a = "", b = "") => !loose(a) || !loose(b) || loose(a) === loose(b);
  const variant = loose(withoutLanguage(kind, typed.variant));
  return (
    loose(t.name) === loose(typed.name) &&
    (!loose(typed.number) || loose(t.number) === loose(typed.number)) &&
    (!variant || loose(withoutLanguage(kind, t.variant ?? "")) === variant) &&
    agrees(t.condition, typed.condition)
  );
}

// Os produtos do estoque iguais ao digitado, um por texto exato. Conta também o lote que já
// vendeu inteiro: é a reposição mais comum.
export function knownProducts(stock: PurchaseItem[], typed: Typed): Known[] {
  if (!loose(typed.kind === "single" ? typed.name : withoutLanguage(typed.kind, typed.name))) {
    return [];
  }
  const products = new Map<string, PurchaseItem[]>();
  for (const t of stock) {
    if (matches(t, typed)) {
      const id = [t.name, t.number, t.variant, t.condition].map(exact).join("|");
      products.set(id, [...(products.get(id) ?? []), t]);
    }
  }
  const asked = languageOf(typed.kind, tagged(typed.kind, typed));
  return [...products]
    .map(([id, lots]) => {
      const newest = lots.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const held = newest.filter((t) => !t.realized);
      const live = held.filter((t) => t.listed && (t.askBRL ?? 0) > 0).sort((a, b) => (a.askBRL ?? 0) - (b.askBRL ?? 0));
      const priced = live[0] ?? newest.find((t) => (t.askBRL ?? 0) > 0);
      const ref = newest.find((t) => t.imageURL || (t.photos ?? []).length > 0) ?? newest[0];
      return {
        id,
        ref,
        units: held.reduce((sum, t) => sum + t.qty, 0),
        askBRL: priced?.askBRL ?? 0,
        cardBRL: priced?.cardBRL ?? 0,
        onSite: live.length > 0,
        // O código do lote mais novo que confere; sem nenhum, o mais novo digitado (G1013).
        gtin: (typed.kind !== "single" && (newest.find((t) => hasGtin(t.gtin)) ?? newest.find((t) => t.gtin))?.gtin) || "",
        noLanguage: asked !== "" && languageOf(typed.kind, tagged(typed.kind, ref)) === "",
      };
    })
    .sort((a, b) => Number(b.units > 0) - Number(a.units > 0) || b.ref.createdAt.localeCompare(a.ref.createdAt));
}

// O cadastro ainda é do mesmo produto: nada que o site compara mudou depois do "É este".
export function stillSame({ ref }: Known, typed: Typed): boolean {
  const same = typed.kind === kindOf(ref) && (typed.kind === "accessory" || typed.game === ref.game) && typed.name === ref.name;
  return (
    same &&
    (typed.kind !== "single" ||
      (typed.number === ref.number && typed.variant === (ref.variant ?? "") && typed.condition === (ref.condition ?? "")))
  );
}

export function knownTitle({ units, askBRL }: Known): string {
  if (units > 0) {
    return `Já temos: ${units} un., ${askBRL > 0 ? brl2(askBRL) : "sem preço"}`;
  }
  return askBRL > 0 ? `Já tivemos, acabou. Último preço ${brl2(askBRL)}` : "Já tivemos, acabou.";
}

// Número e condição de selado só aparecem quando há dois produtos de mesmo nome.
export function knownDetail({ ref, noLanguage }: Known, all: Known[]): string {
  const card = kindOf(ref) === "single";
  const twin = all.some((k) => k.ref !== ref && exact(k.ref.name) === exact(ref.name));
  return [
    ref.name,
    ...(card || twin ? [ref.number, ref.variant, ref.condition || "sem condição"] : []),
    noLanguage ? "sem idioma" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export function moreKnown(hidden: number, kind: FormKind): string {
  return `e mais ${hidden}. ${kind === "single" ? "Preencha a variante para achar o certo." : "Escolha o idioma para achar o certo."}`;
}
