import { numberWithTotal } from "@/lib/card-totals";
import { gradeWords } from "@/lib/grade";
import { SEM_JUROS } from "@/lib/payment";
import { setTitleName } from "@/lib/sets";
import type { Single } from "@/lib/types";

// Lote 174 (G561, G562): título e descrição das páginas de coleção e de carta, com o
// nome da coleção e sem preço. Modelos do Designer em review/design.md, seção "Lote 174".

/** O Google mostra uns 60 caracteres do título. */
export const TITLE_MAX = 60;
const BRAND = " | Collecta";
/** O layout põe " — Collecta" no fim de todo título que não é `absolute`. */
const TEMPLATE_SUFFIX = " — Collecta";

function plain(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function glued(s: string): string {
  return plain(s).replace(/ /g, "");
}

/* ── Coleção ───────────────────────────────────────────────────── */

function collectionWithName(game: string, code: string): { name?: string; pt: boolean } {
  return setTitleName(game, code);
}

/**
 * "Cartas avulsas Escuridão Absoluta (PBL) de Pokémon", "Cartas avulsas OP09 Emperors in
 * the New World de One Piece" ou "Cartas avulsas OP18 de One Piece". Até 60 com o
 * " — Collecta" do layout; se passar, sai a marca; se ainda passar, sai o "de". Se o nome
 * da coleção já tem o jogo, o jogo não repete.
 */
export function collectionTitle(game: string, code: string, gameName: string): string | { absolute: string } {
  const { name, pt } = collectionWithName(game, code);
  const what = !name ? code : pt ? `${name} (${code})` : `${code} ${name}`;
  // "One Piece Heroines Edition" já diz o jogo: como no título da carta, ele não repete.
  if (name && plain(name).includes(plain(gameName))) {
    const own = `Cartas avulsas ${what}`;
    return own.length + TEMPLATE_SUFFIX.length <= TITLE_MAX ? own : { absolute: own };
  }
  const title = `Cartas avulsas ${what} de ${gameName}`;
  if (title.length + TEMPLATE_SUFFIX.length <= TITLE_MAX) {
    return title;
  }
  if (title.length <= TITLE_MAX) {
    return { absolute: title };
  }
  return { absolute: `Cartas avulsas ${what} ${gameName}` };
}

/** "Escuridão Absoluta (PBL)", ou só a sigla quando não há nome oficial. */
export function collectionNamed(game: string, code: string): string {
  const { name } = collectionWithName(game, code);
  return name ? `${name} (${code})` : code;
}

// Sem preço (G550): o trecho do Google fica velho quando o preço muda.
export function collectionDescription(game: string, code: string, gameName: string, count: number): string {
  const cards = count === 1 ? "1 carta avulsa" : `${count} cartas avulsas`;
  return `${cards} da coleção ${collectionNamed(game, code)} de ${gameName} em estoque na Collecta. Conferidas uma a uma, Pix ou cartão em até 6x${SEM_JUROS} e envio para todo o Brasil.`;
}

/* ── Carta ─────────────────────────────────────────────────────── */

type CardFields = Pick<Single, "game" | "gameLabel" | "name" | "number" | "set" | "variant"> &
  Partial<Pick<Single, "slug" | "grade">>;

/**
 * Lote 190 (G608): a nota do slab ("PSA 10") vai no h1 e na aba, logo depois do número.
 * Carta solta não tem nota. Se o nome ou a variante já trazem a nota, ela não repete.
 */
export function cardGrade(item: CardFields): string {
  const grade = (item.grade ?? "").trim();
  if (!grade) {
    return "";
  }
  return plain(`${item.name} ${item.variant ?? ""}`).includes(plain(grade)) ? "" : grade;
}

export interface CleanCard {
  /** O nome sem os parênteses que repetem número, variante, idioma ou coleção. */
  name: string;
  /** O número, com o total do nome ("059/195") ou da tabela da coleção ("141/086", lote 185). */
  number: string;
  /** Variante e os outros parênteses do nome ("Alternate Art Foil", "Reprint"). */
  variant: string;
  /** Idioma que vai no título: JP, PT... Inglês não entra. */
  language: string;
  /** Os parênteses que só existem no nome e diferenciam a carta ("Tournament Pack 2026 Vol. 3"). */
  extras: string[];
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
  return sameNumber(p, n) || n.endsWith(`-${p}`) || p.startsWith(`${n}-`) || (n.includes("-") && sameNumber(p, n.split("-").pop()!));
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
  let totalInName = false;
  const name = item.name
    .replace(/\s*\(([^)]*)\)/g, (_all, raw: string) => {
      const inner = raw.trim();
      const total = /^#?([A-Za-z]*\d+)\s*\/\s*([A-Za-z]*\d+)$/.exec(inner);
      totalInName ||= !!total;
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
  // Lote 185: o total da coleção ("141/086"). Se o nome já traz um total, fica o do nome,
  // mesmo diferente do da coleção (Darkrai 99/102 na 30C): a tabela nunca soma nem troca.
  if (!totalInName && !number.includes("/")) {
    number = numberWithTotal(item.game, item.set, number, { slug: item.slug, japanese: languages.includes("JP") });
  }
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
    extras: extras.filter((e) => kept.includes(e)),
  };
}

/* ── Na tela (lote 181) ─────────────────────────────────────────── */

/**
 * O nome do card da lista: sem os parênteses que repetem número, idioma, variante ou
 * coleção, que a linha de baixo já mostra. Os que diferenciam a carta ficam:
 * "Pikachu (Tournament Pack 2026 Vol. 3)", "Snorlax (Master Ball Pattern)".
 */
export function cardDisplayName(item: CardFields): string {
  const card = cleanCard(item);
  const glued = gluedToName(item, card.extras);
  const rest = card.extras.filter((e) => !glued.includes(e) && !midNumber(e, card.number));
  return [card.name, ...[...glued, ...rest].map((e) => `(${e})`)].join(" ");
}

/**
 * O h1 da página da carta: "Raikou ex 033/103 Foil". O idioma fica na linha de baixo.
 * No slab, a nota vem depois do número: "Charizard ex 199/165 PSA 10 Special Illustration Rare".
 */
export function cardHeading(item: CardFields): string {
  const card = cleanCard(item);
  const glued = gluedToName(item, card.extras);
  let rest = ` ${card.variant} `;
  for (const e of [...glued, ...card.extras.filter((x) => midNumber(x, card.number))]) {
    rest = rest.replace(` ${e} `, " ");
  }
  const name = [card.name, ...glued.map((e) => `(${e})`)].join(" ");
  return [name, card.number, cardGrade(item), rest.trim()].filter(Boolean).join(" ");
}

// "Miss.Valentine(Mikita)" e "Mr.3(Galdino)": o parêntese colado no nome, sem espaço antes,
// é parte do nome oficial. Na tela fica junto do nome, com espaço: "Miss.Valentine (Mikita)".
// ")(" não conta ("Sanji (052)(Alternate Art)"). Só na tela; cleanCard e o título da aba
// seguem iguais.
function gluedToName(item: CardFields, extras: string[]): string[] {
  const out: string[] = [];
  for (const m of item.name.matchAll(/[^\s)]\(([^)]*)\)/g)) {
    const inner = m[1].trim();
    if (extras.includes(inner) && !out.includes(inner)) {
      out.push(inner);
    }
  }
  return out;
}

// "Shanks (004)" com o número ST16-004-AA: o "004" é o meio do número. Só na tela; o título
// da aba segue como o #255 deixou.
function midNumber(extra: string, number: string): boolean {
  return /^\d+$/.test(extra) && number.split("-").some((seg) => /^\d+$/.test(seg) && Number(seg) === Number(extra));
}

/**
 * A coleção como no título da carta: "Reinado Delta (DLR)". Na carta em japonês sai o
 * " (Japanese)", porque a tela já diz Japonês: "30th Celebration".
 */
export function cardCollectionName(item: CardFields): string {
  const named = collectionNamed(item.game, item.set);
  if (!cleanCard(item).language.split(" ").includes("JP")) {
    return named;
  }
  return named.replace(/\s*\(Japanese\)/i, "").trim() || named;
}

/** Se o número da carta já começa com a sigla da coleção ("OP17-040-TR" na OP17). */
export function numberHasSet(item: Pick<Single, "number" | "set">): boolean {
  return !!item.set && glued(item.number ?? "").startsWith(glued(item.set));
}

/**
 * "{Nome} {Nº[/total]} {nota} {variante} {JP} – {Coleção} – {Jogo} | Collecta", sem preço, até 60.
 * A nota do slab (lote 190) fica no começo e nunca cai, como o nome e o número.
 * Corta nesta ordem: a variante, a marca, e o nome da coleção vira a sigla (no One Piece
 * a sigla já está no número, então a coleção sai). Se ainda passar, a coleção sai.
 * Nome, número e jogo ficam sempre, mesmo quando sozinhos já passam de 60.
 */
export function cardTitle(item: CardFields): string {
  const card = cleanCard(item);
  const grade = cardGrade(item);
  const { name: setName } = setTitleName(item.game, item.set);
  const codeInNumber = !!item.set && glued(card.number).startsWith(glued(item.set));
  // O título já diz JP: "30th Celebration (Japanese)" vira "30th Celebration".
  const jp = card.language.split(" ").includes("JP");
  const noJapanese = (c?: string) => (jp && c ? c.replace(/\s*\(Japanese\)\s*$/i, "") || c : c);
  const full = noJapanese(setName ?? (codeInNumber ? undefined : item.set));
  const short = noJapanese(codeInNumber ? undefined : item.set);
  const build = (withVariant: boolean, withBrand: boolean, collection?: string) => {
    const head = [card.name, card.number, grade, withVariant ? card.variant : "", card.language].filter(Boolean).join(" ");
    const hasGame = !!collection && plain(collection).includes(plain(item.gameLabel));
    const tail = [collection, hasGame ? "" : item.gameLabel].filter(Boolean).join(" – ");
    return `${head}${tail ? ` – ${tail}` : ""}${withBrand ? BRAND : ""}`;
  };
  const options = [build(true, true, full), build(false, true, full), build(false, false, full), build(false, false, short), build(false, false)];
  return options.find((t) => t.length <= TITLE_MAX) ?? options[options.length - 1];
}

function cardCollection(item: CardFields): string {
  return collectionNamed(item.game, item.set);
}

export function cardDescription(item: CardFields & { condition: string; soldOut?: boolean }): string {
  const card = cleanCard(item);
  const what = `${card.name} ${card.number}`.trim();
  if (item.soldOut) {
    return `${what} de ${item.gameLabel}, coleção ${cardCollection(item)}, está esgotada na Collecta. Pergunte pelo WhatsApp se vai voltar ao estoque. Envio para todo o Brasil e retirada em Goiânia.`;
  }
  // Lote 190 (G609): o slab não tem condição de carta solta. A nota é da empresa que avaliou.
  const state = item.grade
    ? `graduada ${item.grade}, lacrada no slab. Em estoque.`
    : `condição ${item.condition}. Em estoque, conferida uma a uma.`;
  return `${what} de ${item.gameLabel}, coleção ${cardCollection(item)}, ${state} Envio para todo o Brasil, Pix ou cartão em até 6x${SEM_JUROS}.`;
}

/**
 * O h1 da lista de cartas (lote 181): "Cartas Pokémon avulsas" com 1 jogo, e "Cartas
 * avulsas Reinado Delta (DLR)" com 1 jogo e 1 coleção. Lote 190 (G620): /graduadas com
 * 1 jogo diz as notas à venda, "Cartas Pokémon graduadas PSA 10". Fora isso, a lista com
 * mais de um jogo ou coleção fica como está (undefined).
 */
export function browseHeading({
  kind,
  game,
  gameLabel,
  sets,
  grades = [],
}: {
  kind: string;
  game: string[];
  gameLabel?: string;
  sets: string[];
  /** As notas das slabs do jogo, só em /graduadas. */
  grades?: string[];
}): string | undefined {
  if (kind === "Graduadas" && game.length === 1 && gameLabel && sets.length === 0) {
    const words = gradeWords(grades);
    return words ? `Cartas ${gameLabel} graduadas ${words}` : undefined;
  }
  if (kind !== "Singles" || game.length !== 1 || !gameLabel || sets.length > 1) {
    return undefined;
  }
  return sets.length === 1 ? `Cartas avulsas ${collectionNamed(game[0], sets[0])}` : `Cartas ${gameLabel} avulsas`;
}
