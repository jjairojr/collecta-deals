import { cardHeading, gradeText, hasGradeWords, isGradedCondition, withoutGrade } from "@/lib/grade";
import { setTitleName } from "@/lib/sets";
import type { NameTie, Single } from "@/lib/types";

// G1110: a limpeza do nome da carta mora aqui, sem o resto de lib/titles, para os cards do
// cliente (lista, página e carrinho) usarem a mesma conta do title sem levar o guia dos
// selados junto. lib/titles importa daqui.

export function plain(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function glued(s: string): string {
  return plain(s).replace(/ /g, "");
}

// O jogo é texto, para o card do "Complete com" do carrinho também usar.
export type CardFields = Pick<Single, "gameLabel" | "name" | "number" | "set" | "variant"> & { game: string } & Partial<Pick<Single, "grade" | "nameTie">>;

export interface CleanCard {
  /** O nome sem os parênteses que repetem número, variante, idioma ou coleção. */
  name: string;
  /** O número, com o total quando o cadastro traz ("059/195"). */
  number: string;
  /** Variante e os outros parênteses do nome ("Alternate Art Foil", "Reprint"). */
  variant: string;
  /** Idioma que vai no título: JP, PT... Inglês não entra. */
  language: string;
  /** G1110: o idioma como o cadastro escreve, com o EN. Vai no h1, onde o cliente escolhe por ele. */
  spoken: string;
}

const LANG = /^(JP|JPN|JAP|PT|EN|ING|ES|CHN)$/i;

function langTag(word: string): string | undefined {
  const w = word.toUpperCase();
  if (!LANG.test(w)) {
    return undefined;
  }
  if (w === "JPN" || w === "JAP") {
    return "JP";
  }
  return w === "ING" ? "EN" : w;
}

function sameNumber(a: string, b: string): boolean {
  if (a.toUpperCase() === b.toUpperCase()) {
    return true;
  }
  return /^\d+$/.test(a) && /^\d+$/.test(b) && Number(a) === Number(b);
}

// "(#076)", "(001)" em OP02-001, "(EB03-001-AA)" em EB03-001, "(#059/195)" em 059/195.
function repeatsNumber(inner: string, number: string): boolean {
  const p = inner.replace(/^#/, "").trim().toUpperCase();
  const n = number.toUpperCase();
  if (!p || !n) {
    return false;
  }
  if (sameNumber(p, n) || n.endsWith(`-${p}`) || p.startsWith(`${n}-`) || (n.includes("-") && sameNumber(p, n.split("-").pop()!))) {
    return true;
  }
  // G1042: "(118)" em OP16-118-AA. Só número: "(AA)" não é o código.
  return /^\d+$/.test(p) && n.split("-").some((seg) => sameNumber(p, seg));
}

// "(30th Celebration JP)" nas cartas da coleção "30th Celebration (Japanese)".
function repeatsSet(inner: string, item: CardFields): boolean {
  const noLang = (s: string) => plain(s).replace(/\b(jp|jpn|japanese|en|english|pt)\b/g, "").replace(/\s+/g, " ").trim();
  const p = noLang(inner);
  if (!p) {
    return false;
  }
  const { name } = setTitleName(item.game, item.set);
  return [item.set, name ?? ""].some((s) => s && noLang(s) === p);
}

export function cleanCard(item: CardFields): CleanCard {
  let number = (item.number ?? "").trim();
  const languages: string[] = [];
  const variantWords: string[] = [];
  for (const word of (item.variant ?? "").replace(/[()]/g, " ").split(/\s+/).filter(Boolean)) {
    const lang = langTag(word);
    if (lang) {
      languages.push(lang);
    } else {
      variantWords.push(word);
    }
  }
  const variant = variantWords.join(" ");
  const extras: string[] = [];
  const name = item.name
    .replace(/\s*\(([^)]*)\)/g, (_all, raw: string) => {
      const inner = raw.trim();
      const total = /^#?([A-Za-z]*\d+)\s*\/\s*([A-Za-z]*\d+)$/.exec(inner);
      if (total && !number.includes("/") && sameNumber(total[1], number)) {
        number = `${number}/${total[2]}`;
        return " ";
      }
      if (repeatsNumber(inner, number)) {
        return " ";
      }
      const lang = langTag(inner);
      if (lang) {
        languages.push(lang);
        return " ";
      }
      if (plain(inner) === plain(variant) || repeatsSet(inner, item)) {
        return " ";
      }
      extras.push(inner);
      return " ";
    })
    .replace(/\s+/g, " ")
    .trim()
    // "Donquixote Doflamingo - OP14-069" e "Jewelry Bonney -PRB02-004": o código no fim,
    // depois de um hífen solto, repete o número. Hífen colado ("Ho-Oh", "Porygon-Z") fica.
    .replace(/\s+-\s*(\S+)$/, (all: string, code: string) => (repeatsNumber(code, number) ? "" : all));
  // "(Master Ball Pattern)" com a variante "Master Ball": fica só o mais completo.
  const parts = [...extras, variant].filter(Boolean);
  const kept = parts.filter(
    (p, i) => !parts.some((q, j) => j !== i && plain(q).includes(plain(p)) && (plain(q) !== plain(p) || j < i)),
  );
  return {
    name: name || item.name.trim(),
    number,
    variant: kept.join(" "),
    language: [...new Set(languages)].filter((l) => l !== "EN").join(" "),
    spoken: [...new Set(languages)].join(" "),
  };
}

// "(PSA 10)" no nome vira variante em cleanCard, e a variante é a 1ª a sair: a nota fica no
// título e sai da variante. A nota escrita no nome limpo sai dele e vai depois do número
// (G1028, igual ao h1). Só se não der para tirar ela fica no nome e não entra de novo.
export function titleGrade(item: CardFields, card: CleanCard): { name: string; grade: string; variant: string } {
  const grade = gradeText(item.grade);
  const name = grade ? withoutGrade(card.name, grade) : card.name;
  if (!grade || hasGradeWords(name, grade)) {
    return { name, grade: "", variant: card.variant };
  }
  const words = plain(grade).split(" ");
  const kept = card.variant.split(/\s+/).filter(Boolean);
  for (let i = 0; i + words.length <= kept.length; i++) {
    if (kept.slice(i, i + words.length).map(plain).join(" ") === words.join(" ")) {
      // O "GEM MT" logo depois da nota sai junto, como no h1, mesmo depois de um sinal solto.
      let k = i + words.length;
      while (k < kept.length && plain(kept[k]) === "") k++;
      const gem = /^gem (mt|mint)$/;
      const end = gem.test(plain(kept[k] ?? "")) ? k + 1 : gem.test(kept.slice(k, k + 2).map(plain).join(" ")) ? k + 2 : i + words.length;
      kept.splice(i, end - i);
      break;
    }
  }
  return { name, grade, variant: kept.join(" ") };
}

// "Foil" e "Normal" dizem o acabamento, e "(3 cartas)" a quantidade, não a versão da carta:
// saem antes da coleção.
const FINISH = /^(foil|normal|non-?foil)$/i;
const CARD_COUNT = /(^|\s)\d+ cartas?(?=\s|$)/gi;

/**
 * G1042: a versão é a variante sem o acabamento ("Alternate Art", não "Foil"). Ela não repete
 * o que o nome já diz: "Luffy Alternate Art" com a variante "Alternate Art" fica sem versão.
 */
export function cardVersion(name: string, variant: string): { variant: string; version: string } {
  const words = variant.split(/\s+/).filter(Boolean);
  const version = words
    .filter((w) => !FINISH.test(w))
    .join(" ")
    .replace(CARD_COUNT, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (version && ` ${plain(name)} `.includes(` ${plain(version)} `)) {
    return { variant: words.filter((w) => FINISH.test(w)).join(" "), version: "" };
  }
  return { variant: words.join(" "), version };
}

/* ── G1110, G1136 e G1140: o mesmo nome limpo no h1, no card, no alt e no Product ── */

interface CardNameParts {
  name: string;
  number: string;
  grade: string;
  version: string;
  finish: string;
  language: string;
}

// A mesma limpeza do title: cleanCard + titleGrade + cardVersion. O idioma fica como o
// cadastro escreve, com o EN.
function cardNameParts(item: CardFields): CardNameParts {
  const clean = cleanCard(item);
  const { name, grade, variant: graded } = titleGrade(item, clean);
  const { variant, version } = cardVersion(name, graded);
  const finish = variant
    .split(/\s+/)
    .filter((w) => FINISH.test(w))
    .join(" ");
  return { name, number: clean.number, grade, version, finish, language: clean.spoken };
}

/**
 * "{nome} {nº[/total]} {nota da slab} {versão} {idioma}": número uma vez, sem parênteses nem "#".
 * O acabamento (Foil, Normal) só entra quando outra carta do catálogo tem o mesmo nome
 * (`nameTie`). Se ainda repetir, entra a sigla da coleção, e o acabamento fica; se nem assim
 * desempata, fica o h1 de antes. No g:title do feed (`withFinish`), o acabamento entra sempre.
 */
function cardHead(item: CardFields, withFinish = false): string {
  if (item.nameTie === "raw") {
    return cardHeading(item);
  }
  const p = cardNameParts(item);
  const finish = withFinish || item.nameTie === "finish" || item.nameTie === "set" ? p.finish : "";
  const set = item.nameTie === "set" ? (item.set ?? "") : "";
  return [p.name, p.number, p.grade, p.version, finish, set, p.language].filter(Boolean).join(" ");
}

// " – {Coleção} – Carta {Jogo}", como o alt de antes: a coleção pelo nome; sem nome, a sigla,
// como no title (#588), menos quando o número já traz o código (One Piece). A carta JP perde
// o " (Japanese)", como no title, e o jogo não repete quando a coleção já diz: "Carta Pokémon GO".
function cardNameTail(item: CardFields): string {
  const { name } = setTitleName(item.game, item.set);
  let collection = name ?? (numberHasSet(item) ? "" : (item.set ?? ""));
  if (cleanCard(item).language.split(" ").includes("JP")) {
    collection = collection.replace(/\s*\(Japanese\)\s*$/i, "") || collection;
  }
  const hasGame = !!collection && plain(collection).includes(plain(item.gameLabel));
  if (hasGame) {
    return `Carta ${collection}`;
  }
  return [collection, `Carta ${item.gameLabel}`].filter(Boolean).join(" – ");
}

/** Se o número da carta já começa com a sigla da coleção ("OP17-040-TR" na OP17). */
export function numberHasSet(item: Pick<CardFields, "number" | "set">): boolean {
  return !!item.set && glued(item.number ?? "").startsWith(glued(item.set));
}

/** G1110: o h1 da página da carta. */
export function cardName(item: CardFields): string {
  return cardHead(item);
}

/**
 * G1110: o Product.name, inteiro e sem teto: o h1 + " – {Coleção} – Carta {Jogo}". G1136: é
 * também o alt da foto da carta, na página, na lista e no carrinho.
 */
export function cardProductName(item: CardFields): string {
  return [cardHead(item), cardNameTail(item)].filter(Boolean).join(" – ") || `Carta ${item.gameLabel}`;
}

/**
 * G1110: o g:title do feed (Google e Meta): o Product.name, com "Carta {Jogo}", mais o acabamento
 * (Foil) mesmo sem par e a condição no fim; a slab não repete a nota. Passando do teto, sai
 * primeiro o acabamento e depois a coleção. O nome, o número, o idioma e "Carta {Jogo}" ficam.
 */
export function cardFeedTitle(item: CardFields & { condition: string }, max = 150): string {
  const slab = !!gradeText(item.grade) || isGradedCondition(item.condition);
  const condition = slab || !item.condition ? "" : ` · ${item.condition}`;
  const build = (withFinish: boolean, withCollection: boolean) => {
    const tail = withCollection ? cardNameTail(item) : `Carta ${item.gameLabel}`;
    return `${[cardHead(item, withFinish), tail].filter(Boolean).join(" – ")}${condition}`;
  };
  const tries = [build(true, true), build(false, true), build(false, false)];
  return tries.find((t) => t.length <= max) ?? tries[tries.length - 1];
}

/**
 * G1140: o card da lista. O nome limpo em cima, sem o número, o idioma e a variante, que a
 * linha de baixo mostra; a versão que só o nome traz ("Master Ball Pattern") fica nele. Embaixo,
 * o número inteiro ("059/195"). Se o nome não desempata no catálogo, fica o nome de antes.
 */
export function cardListName(item: CardFields): { name: string; number: string; japanese: boolean } {
  const p = cardNameParts(item);
  const below = ` ${plain(item.variant ?? "")} `;
  const version = p.version && !below.includes(` ${plain(p.version)} `) ? p.version : "";
  return {
    name: item.nameTie === "raw" ? item.name : [p.name, version].filter(Boolean).join(" "),
    number: p.number,
    japanese: p.language.split(" ").includes("JP"),
  };
}

/**
 * G1110: o desempate do nome no catálogo inteiro (no ar e esgotadas). Duas cartas com o mesmo
 * h1 ficam com o acabamento ("Cavendish OP10-045 Foil" e "Cavendish OP10-045"); se ainda
 * repetir, com a sigla da coleção ("Calm Rune R02A Alternate Art SFD" e "... UNL"); se nem
 * assim, com o h1 de antes. O cadastro não muda.
 */
export function nameTies(items: (CardFields & { slug: string })[]): Map<string, NameTie> {
  const ties = new Map<string, NameTie>();
  const clashing = (name: (item: CardFields & { slug: string }) => string) => {
    const slugs = new Map<string, Set<string>>();
    for (const item of items) {
      const key = name(item);
      slugs.set(key, (slugs.get(key) ?? new Set()).add(item.slug));
    }
    return items.filter((item) => slugs.get(name(item))!.size > 1).map((item) => item.slug);
  };
  for (const slug of clashing((item) => cardHead({ ...item, nameTie: undefined }))) {
    ties.set(slug, "finish");
  }
  for (const slug of clashing((item) => cardHead({ ...item, nameTie: ties.get(item.slug) }))) {
    ties.set(slug, "set");
  }
  for (const slug of clashing((item) => cardHead({ ...item, nameTie: ties.get(item.slug) }))) {
    ties.set(slug, "raw");
  }
  return ties;
}
