import { SEM_JUROS } from "@/lib/payment";
import { gradeText, hasGradeWords, withoutGrade } from "@/lib/grade";
import { contentsOf } from "@/lib/sealed-guide";
import { setTitleName } from "@/lib/sets";
import type { Sealed, Single } from "@/lib/types";

// Lote 174 (G561, G562): título e descrição das páginas de coleção e de carta, com o
// nome da coleção e sem preço. Modelos do Designer em review/design.md, seção "Lote 174".

/** O Google mostra uns 60 caracteres do título. */
export const TITLE_MAX = 60;
/** G1042: com a versão, o título da carta vai até 72. */
const TITLE_CAP = 72;
/** Jogos em que o código da carta (OP06-115, ST12-003) já diz o jogo. */
const CODE_SAYS_GAME = new Set(["onepiece"]);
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

type CardFields = Pick<Single, "game" | "gameLabel" | "name" | "number" | "set" | "variant"> & Partial<Pick<Single, "grade">>;

export interface CleanCard {
  /** O nome sem os parênteses que repetem número, variante, idioma ou coleção. */
  name: string;
  /** O número, com o total quando o cadastro traz ("059/195"). */
  number: string;
  /** Variante e os outros parênteses do nome ("Alternate Art Foil", "Reprint"). */
  variant: string;
  /** Idioma que vai no título: JP, PT... Inglês não entra. */
  language: string;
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
  };
}

// G1018 R1: a nota da slab mora em lib/grade, que o h1 da página (cliente) também usa.
export { gradeTag } from "@/lib/grade";

// "(PSA 10)" no nome vira variante em cleanCard, e a variante é a 1ª a sair: a nota fica no
// título e sai da variante. A nota escrita no nome limpo sai dele e vai depois do número
// (G1028, igual ao h1). Só se não der para tirar ela fica no nome e não entra de novo.
function titleGrade(item: CardFields, card: CleanCard): { name: string; grade: string; variant: string } {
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
function cardVersion(name: string, variant: string): { variant: string; version: string } {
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

/**
 * "{Nome} {Nº[/total]} {nota} {variante} {JP} – {Coleção} – {Jogo} | Collecta", sem preço,
 * até 60. Corta nesta ordem: o acabamento da variante, a marca, e o nome da coleção vira a
 * sigla (no One Piece a sigla já está no número, então a coleção sai). Se ainda passar, a
 * coleção sai. Nome, número, nota (G1018 R1), versão (G1042) e jogo ficam sempre, mesmo
 * quando sozinhos já passam de 60. Com ou sem a versão, a coleção só vira a sigla acima de 72
 * (G1090), e no One Piece o jogo sai quando o title passa de 72. Se ainda passar de 72, fica o title sem a
 * versão, como está hoje.
 */
export function cardTitle(item: CardFields): string {
  const clean = cleanCard(item);
  const { name, grade, variant: graded } = titleGrade(item, clean);
  const { variant, version } = cardVersion(name, graded);
  const card = { ...clean, name, variant };
  const { name: setName } = setTitleName(item.game, item.set);
  const codeInNumber = !!item.set && glued(card.number).startsWith(glued(item.set));
  // O título já diz JP: "30th Celebration (Japanese)" vira "30th Celebration".
  const jp = card.language.split(" ").includes("JP");
  const noJapanese = (c?: string) => (jp && c ? c.replace(/\s*\(Japanese\)\s*$/i, "") || c : c);
  const full = noJapanese(setName ?? (codeInNumber ? undefined : item.set));
  const short = noJapanese(codeInNumber ? undefined : item.set);
  const build = (middle: string, withBrand: boolean, collection?: string) => {
    const head = [card.name, card.number, grade, middle, card.language].filter(Boolean).join(" ");
    const hasGame = !!collection && plain(collection).includes(plain(item.gameLabel));
    const tail = [collection, hasGame ? "" : item.gameLabel].filter(Boolean).join(" – ");
    return `${head}${tail ? ` – ${tail}` : ""}${withBrand ? BRAND : ""}`;
  };
  const fit = (withVariant: string, middle: string) => {
    const options = [build(withVariant, true, full), build(middle, true, full), build(middle, false, full), build(middle, false, short), build(middle, false)];
    return options.find((t) => t.length <= TITLE_MAX) ?? options[options.length - 1];
  };
  // O title sem a versão, como era antes da G1042.
  const before = fit(graded, "");
  let title = fit(card.variant, version);
  // Com a versão ("Inglês", "Special Art") ou sem ela (G1090), a coleção só vira a sigla
  // acima de 72: o nome da coleção vale como a versão.
  if (full && short && !title.includes(full) && build(version, false, full).length <= TITLE_CAP) {
    title = build(version, false, full);
  }
  // No One Piece o código da carta já diz o jogo: passou de 72, o " – One Piece" sai.
  const gameEnd = ` – ${item.gameLabel}`;
  if (title.length > TITLE_CAP && CODE_SAYS_GAME.has(item.game) && title.endsWith(gameEnd)) {
    title = title.slice(0, -gameEnd.length);
  }
  // Ainda passou de 72: fica o de antes, como está hoje.
  return title.length > TITLE_CAP ? before : title;
}

function cardCollection(item: CardFields): string {
  return collectionNamed(item.game, item.set);
}

/** G1111: o Google mostra uns 155 caracteres da descrição. */
export const DESCRIPTION_MAX = 155;

/**
 * "{Nome} {Nº[/total]} {versão}, carta japonesa de {Jogo}, coleção {Coleção} ({CÓD}), condição
 * {cond}. Em estoque, ...". A versão é a do title (G1042): sem o acabamento e sem a nota da
 * slab, que já está na condição. "carta japonesa" só com JP (G1111). Até 155, o fim sai
 * frase por frase; a 1ª frase fica sempre, mesmo quando sozinha já passa. A coleção perde o
 * " (Japanese)" do fim só aqui: o "carta japonesa" já diz (sets.ts e o title ficam iguais).
 * Esgotada: sai o envio, depois o WhatsApp encurta, e só então sai.
 */
export function cardDescription(item: CardFields & { condition: string; soldOut?: boolean }): string {
  const card = cleanCard(item);
  const { name, variant: graded } = titleGrade(item, card);
  const { version } = cardVersion(name, graded);
  const what = [name, card.number, version].filter(Boolean).join(" ");
  const jp = card.language.split(" ").includes("JP");
  const collection = cardCollection(item).replace(/ \(Japanese\)$/, "");
  const head = `${what}${jp ? ", carta japonesa" : ""} de ${item.gameLabel}, coleção ${collection}`;
  let options: string[];
  if (item.soldOut) {
    const first = `${head}, está esgotada na Collecta.`;
    const ask = `${first} Pergunte pelo WhatsApp se vai voltar ao estoque.`;
    options = [`${ask} Envio para todo o Brasil e retirada em Goiânia.`, ask, `${first} Pergunte no WhatsApp se volta.`, first];
  } else {
    const first = `${head}, condição ${item.condition}.`;
    const stock = `${first} Em estoque, conferida uma a uma.`;
    options = [
      `${stock} Envio para todo o Brasil, Pix ou cartão em até 6x${SEM_JUROS}.`,
      `${stock} Envio para todo o Brasil.`,
      stock,
      `${first} Em estoque.`,
      first,
    ];
  }
  return options.find((d) => d.length <= DESCRIPTION_MAX) ?? options[options.length - 1];
}

/* ── Selado ────────────────────────────────────────────────────── */

type SealedFields = Pick<Sealed, "game" | "gameLabel" | "name" | "headline" | "language">;

// "24 pacotes com 12 cartas cada..." e "1 pacote com 12 cartas": só quando o "O que vem"
// começa com a quantidade de pacotes. "1 Double Pack: 2 pacotes..." não conta.
const PACKS = /^(\d+) (pacotes?)\b/i;

// G1028 A1: o nome que já diz quantos pacotes vêm ("Blister Triplo" = 3). Só em
// português: "Double Pack" fica de fora.
const COUNT_WORDS: [RegExp, number][] = [
  [/\bunit[aá]rio\b/i, 1],
  [/\bduplo\b/i, 2],
  [/\btriplo\b/i, 3],
  [/\bqu[aá]druplo\b/i, 4],
];

/** O nome já diz os n pacotes: "Triplo" com 3, ou "Booster …" (que não é Box nem Bundle) com 1. */
function nameSaysPacks(name: string, n: number): boolean {
  if (COUNT_WORDS.some(([word, count]) => count === n && word.test(name))) {
    return true;
  }
  return n === 1 && /^booster\s+(?!(box|bundle)\b)\S/i.test(name.trim());
}

/**
 * G1018 R2: "(24 pacotes)", lido do "O que vem". Vazio sem o texto ou quando o nome já diz
 * (G1028 A1: "Blister Triplo" com 3, "Booster OP18" com 1). Combo segue com o número.
 */
export function sealedPacks(item: SealedFields): string {
  const m = PACKS.exec(contentsOf(item) ?? "");
  if (!m || /\d+\s*pacotes?\b/i.test(item.name) || nameSaysPacks(item.headline ?? item.name, Number(m[1]))) {
    return "";
  }
  return `(${m[1]} ${m[2].toLowerCase()})`;
}

// "OP18 The Dominance of God" → "OP18": o subtítulo da coleção que já está em lib/sets.
function withoutSubtitle(name: string, game: string): string {
  for (const code of name.match(/\b[A-Z]{1,4}-?\d{1,3}[a-z]?\b/gi) ?? []) {
    const sub = setTitleName(game, code.toUpperCase().replace("-", "")).name;
    if (!sub) {
      continue;
    }
    const at = name.toLowerCase().indexOf(`${code} ${sub}`.toLowerCase());
    if (at >= 0) {
      return `${name.slice(0, at + code.length)}${name.slice(at + code.length + sub.length + 1)}`.replace(/\s+/g, " ").trim();
    }
  }
  return name;
}

const ETB_LINE = "Coleção Treinador Avançado";
const ETB_PART = /^cole[cç][aã]o treinador avan[cç]ado$/i;
const ETB_WORDS = /cole[cç][aã]o treinador avan[cç]ado/i;
const POKEMON_CENTER = /^pok[eé]mon center$/i;
// O headline troca o "(ETB)" do nome por "Elite Trainer Box" na frente: os dois já dizem ETB.
const ETB_SAID = /\betb\b|elite trainer box/i;

/**
 * G1041: quem busca escreve "etb". "Coleção Treinador Avançado - Celebração de 30 Anos" vira
 * "Coleção Treinador Avançado (ETB) - Celebração de 30 Anos" no title e na description. O
 * nome do cadastro não muda. Nome que já diz ETB ou Elite Trainer Box, ou que não é Coleção
 * Treinador Avançado, fica igual.
 */
export function etbName(name: string): string {
  return ETB_SAID.test(name) ? name : name.replace(ETB_WORDS, (words) => `${words} (ETB)`);
}

/**
 * G1018 R4: "ETB {coleção} ({n} pacotes) – Coleção Treinador Avançado | Collecta", para o
 * nome "Coleção Treinador Avançado - {série} - {coleção}[ - Pokémon Center]". A coleção é o
 * último trecho, sem a série; "Pokémon Center" vem logo depois dela, porque é outro produto.
 * Corta nesta ordem até caber em 60: a marca, os pacotes. "ETB", a coleção e "Coleção
 * Treinador Avançado" ficam sempre. Sem esse molde no nome (ou com "ETB"), não se aplica.
 */
function etbTitle(full: string, packs: string): string | undefined {
  if (/\betb\b/i.test(full)) {
    return undefined;
  }
  const parts = full
    .replace(/\((ING|PT-BR|JP|JAP)\)/gi, " ")
    .split(/\s+-\s+/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const rest = parts.filter((p) => !ETB_PART.test(p) && !POKEMON_CENTER.test(p));
  if (!parts.some((p) => ETB_PART.test(p)) || rest.length === 0) {
    return undefined;
  }
  const collection = [rest[rest.length - 1], parts.find((p) => POKEMON_CENTER.test(p))].filter(Boolean).join(" ");
  const build = (withPacks: boolean, withBrand: boolean) =>
    `ETB ${[collection, withPacks ? packs : ""].filter(Boolean).join(" ")} – ${ETB_LINE}${withBrand ? BRAND : ""}`;
  const options = [build(true, true), build(true, false), build(false, false)];
  return options.find((t) => t.length <= TITLE_MAX) ?? options[options.length - 1];
}

/**
 * G1018 R2 e R3: "{Nome} {(N pacotes)} · {Jogo} | Collecta", sem preço, até 60. O jogo não
 * entra quando o nome já tem. Corta nesta ordem: a marca, o subtítulo da coleção, o jogo.
 * Nome do produto, código e pacotes ficam sempre, mesmo quando sozinhos passam de 60.
 * G1028 A2: o jogo só sai quando isso faz o título caber em 60. Se nem assim cabe, ele fica.
 */
export function sealedProductTitle(item: SealedFields): { absolute: string } {
  const packs = sealedPacks(item);
  const etb = etbTitle(item.headline ?? item.name, packs);
  if (etb) {
    return { absolute: etb };
  }
  // G1041: Coleção Treinador Avançado fora do molde do etbTitle também diz "ETB".
  const full = etbName(item.headline ?? item.name);
  const hasGame = plain(full).includes(plain(item.gameLabel));
  const build = (name: string, withGame: boolean, withBrand: boolean) =>
    `${[name, packs].filter(Boolean).join(" ")}${withGame && !hasGame ? ` · ${item.gameLabel}` : ""}${withBrand ? BRAND : ""}`;
  const short = withoutSubtitle(full, item.game);
  const options = [build(full, true, true), build(full, true, false), build(short, true, false), build(short, false, false)];
  return { absolute: options.find((t) => t.length <= TITLE_MAX) ?? build(short, true, false) };
}
