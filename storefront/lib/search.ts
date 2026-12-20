import { ACCESSORY_CATEGORIES } from "@/lib/accessory-guide";
import { GAME_NAMES } from "@/lib/games";
import { SEALED_COLLECTIONS } from "@/lib/sealed-guide";
import { setName, setTotal } from "@/lib/sets";
import type { Accessory, Sealed, Single } from "@/lib/types";

// Busca do site: cartas, selados e acessórios do catálogo que o servidor já
// carregou. Todas as palavras do termo precisam bater, em qualquer ordem, sem
// depender de acento, hífen, barra ou plural. Roda no servidor; a página recebe só
// o que achou.

export type Product = Single | Sealed | Accessory;
export type SearchKind = "sealed" | "single" | "accessory";

export interface SearchCatalog {
  singles: Single[];
  sealed: Sealed[];
  accessories: Accessory[];
  soldOut: { singles: Single[]; sealed: Sealed[]; accessories: Accessory[] };
}

export interface SearchResult {
  sealed: Sealed[];
  singles: Single[];
  accessories: Accessory[];
  total: number;
  /** Tipos com resultado, o do produto mais parecido com o termo primeiro. */
  order: SearchKind[];
  /** Só quando nada em estoque bate: produtos que o site tem, esgotados. */
  soldOut: Product[];
  /** O termo com a escrita corrigida, quando foi ele que achou. */
  corrected?: string;
  /** Pedaços do termo que acham algo, quando o termo inteiro não acha. */
  parts: string[];
  /**
   * Só quando o termo é só um número com o total ("199/165", "GG30/GG70") e não acha
   * nada: as cartas em estoque com aquele número, de qualquer coleção. A regra fica: o
   * número sozinho não entra no resultado; a tela mostra estas cartas à parte (G390).
   * `number` é o termo como foi digitado, em maiúscula.
   */
  byNumber?: { number: string; singles: Single[] };
  /**
   * Só quando o termo é um código de carta que não temos ("op09-001") e a coleção dele
   * tem algo em estoque: o código em maiúscula e a coleção, para a tela oferecer a lista
   * dela (G505). A coleção também vai em `parts`.
   */
  missingCode?: { code: string; set: string };
}

/* ── Texto ─────────────────────────────────────────────────────── */

const STOP = new Set(["de", "da", "do", "das", "dos", "e", "em", "com", "para", "pra", "a", "o", "as", "os", "the", "of"]);
const PROTECTOR_WORD = /^protetor(es)?$/;
const CARD_WORD = /^(carta|cartas|card|cards)$/;

function plain(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/['’`´]/g, "")
    .toLowerCase();
}

function singular(word: string): string {
  if (/oes$/.test(word)) {
    return word.replace(/oes$/, "ao");
  }
  if (word === "boxes") {
    return "box";
  }
  return word.length >= 4 && /[^s]s$/.test(word) ? word.slice(0, -1) : word;
}

/** "OP16-118" vira ["op", "16", "118"]; zeros à esquerda não contam. */
function tokens(text: string): string[] {
  return (plain(text).match(/[a-z]+|\d+/g) ?? []).map((t) =>
    /\d/.test(t) ? t.replace(/^0+(?=\d)/, "") : singular(t),
  );
}

const isNumber = (token: string) => /^\d/.test(token);

// As palavras coladas, para "op-18", "op 18" e "op18" (ou "deck box" e "deckbox")
// serem a mesma coisa. Entre dois números fica uma barra: "18" seguido de "1" não é
// o número 181. `starts` e `ends` guardam onde cada palavra começa e acaba.
interface Glued {
  text: string;
  starts: Set<number>;
  ends: Set<number>;
}

function glue(list: string[]): Glued {
  const starts = new Set<number>();
  const ends = new Set<number>();
  let text = "";
  list.forEach((token, i) => {
    if (i > 0 && isNumber(token) && isNumber(list[i - 1])) {
      text += "/";
    }
    starts.add(text.length);
    text += token;
    ends.add(text.length);
  });
  return { text, starts, ends };
}

const EXACT = 1;
const PREFIX = 0.6;
const MIN_PREFIX = 4;

// Palavra inteira vale mais que começo de palavra. O começo só conta com 4 letras ou
// mais: "mew" não traz Mewtwo, "chari" traz Charizard. Número é sempre inteiro.
function wordMatch(word: string, field: Glued): number {
  let best = 0;
  for (let at = field.text.indexOf(word); at >= 0; at = field.text.indexOf(word, at + 1)) {
    if (!field.starts.has(at)) {
      continue;
    }
    if (field.ends.has(at + word.length)) {
      return EXACT;
    }
    const tail = word.match(/[a-z]+$/);
    if (tail && tail[0].length >= MIN_PREFIX) {
      best = PREFIX;
    }
  }
  return best;
}

/* ── Apelidos ──────────────────────────────────────────────────── */

// Outros nomes do mesmo produto, como o cliente escreve. Só entra aqui o que é de
// fato a mesma coisa: apelido nunca troca um produto por outro.
const NICKNAMES: { match: RegExp; words: string }[] = [
  { match: /\betb\b|elite trainer|treinador avancado/, words: "etb elite trainer box colecao caixa treinador avancado" },
  { match: /caixa de booster|booster box|\bbb$/, words: "booster box display" },
  { match: /\bcaixa\b/, words: "box" },
  { match: /\bbox\b/, words: "caixa" },
  { match: /\bfichario\b|\balbum\b/, words: "pasta fichario album binder" },
  { match: /\bplaymat\b/, words: "tapete" },
  { match: /\bdeck\b|\bbaralho\b/, words: "deck baralho" },
  { match: /deck inicial/, words: "starter deck" },
  { match: /\b30th\b/, words: "30 anos" },
  { match: /\b30 anos\b/, words: "30th" },
  // G821: o nome da coleção nas duas línguas.
  { match: /\bcelebracao\b/, words: "celebration" },
  { match: /\bcelebration\b/, words: "celebracao" },
  { match: /\bluffy\b/, words: "monkey d luffy" },
  { match: /\(chn\)|\bchines/, words: "chines chinesa china chn" },
  // G441: "pre release" e "tin" são como o cliente chama o kit e a lata.
  { match: /pre.?lancamento|pre.?release/, words: "pre release prerelease pre lancamento" },
  { match: /\blatas?\b|\btins?\b/, words: "lata latas tin tins" },
];

// Como o cliente chama o acessório (G440, G441). Só em acessório: "Shield" também é nome de
// coleção, e "Protector" é nome de carta.
const ACCESSORY_NICKNAMES: { match: RegExp; words: string }[] = [
  { match: /sleeve|shield/, words: "protetor protetores capa capas capinha capinhas" },
  { match: /toploader/, words: "protetor protetores" },
  // Dice Box guarda dado, não deck.
  { match: /central box|deck ?box|commander box/, words: "porta deck portadeck" },
  // G253: a cor nas duas línguas ("sleeve branca" acha o White; "black" acha o Preto).
  ...[
    ["white", "branco branca"],
    ["black", "preto preta"],
    ["red", "vermelho vermelha"],
    ["blue", "azul"],
    ["green", "verde"],
    ["purple", "roxo roxa"],
    ["pink", "rosa"],
    ["gr[ae]y", "cinza"],
    ["yellow", "amarelo amarela"],
    ["orange", "laranja"],
    ["brown", "marrom"],
    ["clear", "transparente"],
  ].map(([en, pt]) => ({
    match: new RegExp(`\\b(${en}|${pt.replace(" ", "|")})\\b`),
    words: `${en.replace("gr[ae]y", "gray grey")} ${pt}`,
  })),
];

// G253: o nome do jogo junto do acessório ("sleeve pokemon", "album pokemon") só diz
// para que jogo é. Acessório que não cita jogo nenhum serve para todos: a palavra não
// conta nem a favor nem contra, desde que outra palavra do termo ache o acessório.
// "The One Sleeves" não é de One Piece: o jogo citado é procurado pelo nome inteiro.
// Só os jogos que a loja vende (STORE_GAMES).
const GAME_WORDS = new Set(["pokemon", "one", "piece", "onepiece", "riftbound", "tcg"]);
const NAMES_A_GAME = /\b(pokemon|one ?piece|riftbound)\b/;

// Apelidos que moram no nome ou na variante da carta ("Alternate Art" às vezes só
// está na variante).
const CARD_NICKNAMES: { match: RegExp; words: string }[] = [
  { match: /\balternate art\b/, words: "alt art" },
  // G506: a raridade em sigla e com o nome do arquivo oficial da Pokémon Brasil
  // ("Ilustração Rara Especial", "Ilustração Rara"). "ir" não traz carta SIR.
  { match: /\bspecial illustration rare\b/, words: "sir ilustracao rara especial" },
  { match: /(?<!special )\billustration rare\b/, words: "ir ilustracao rara" },
  // G509: o nome impresso na carta em português, conferido no arquivo oficial da
  // Pokémon Brasil (sv02/172 "Ordem da Chefia", sv02/185 "Kissera").
  { match: /\bboss.?s orders\b/, words: "ordem da chefia" },
  { match: /\biono\b/, words: "kissera" },
];

const LANGUAGES: { match: RegExp; words: string }[] = [
  { match: /\bjp\b|\bjap|\bjapon/, words: "japones japonesa japao jap jp" },
  { match: /\ben\b|\bing\b|\bingles/, words: "ingles inglesa ing en" },
  { match: /\bpt\b|\bport\b|\bportug/, words: "portugues portuguesa port pt br" },
];

// Coleções sem página própria que o cliente busca pelo nome em inglês (lojas de fora,
// vídeos). Só o nome oficial nas duas línguas (G404).
const SEALED_NAMES_EN: [pt: string, en: string][] = [
  ["Evoluções Prismáticas", "Prismatic Evolutions"],
  ["Fogo Fantasmagórico", "Phantasmal Flames"],
  ["Heróis Excelsos", "Ascended Heroes"],
];

// "Reinado Delta" e "Delta Reign" são a mesma coleção: o nome nas duas línguas.
const BILINGUAL = [
  ...SEALED_COLLECTIONS.filter((c) => c.nameEN).map((c) => {
    const en = plain(c.nameEN!).split("—").pop()!.trim();
    return { names: [plain(c.short), en], words: `${c.short} ${en}` };
  }),
  ...SEALED_NAMES_EN.map(([pt, en]) => ({ names: [plain(pt), plain(en)], words: `${pt} ${en}` })),
];

/* ── Índice ────────────────────────────────────────────────────── */

interface Doc<T extends Product = Product> {
  item: T;
  name: Glued;
  /** Campos do mais forte para o mais fraco, depois do nome. */
  fields: { glued: Glued; weight: number }[];
  number: string[];
  words: string[];
  /** Acessório que não cita jogo nenhum: o nome do jogo no termo não o tira da lista. */
  anyGame: boolean;
}

const NAME = 100;
const CODE = 70;
const NICKNAME = 40;
const GROUP = 20;

const KIND_WORDS: Record<SearchKind, string> = {
  // G823: "charizard card" é "charizard carta".
  single: "carta avulsa single card",
  sealed: "selado lacrado",
  accessory: "acessorio",
};

function docOf<T extends Product>(item: T): Doc<T> {
  // "EustassCaptainKid" e "TopLoader" escondem as palavras no meio.
  const name = tokens(item.name.replace(/([a-z])([A-Z])/g, "$1 $2"));
  const lower = plain(item.name);
  const variant = item.kind === "single" ? (item.variant ?? "") : "";
  const language = plain(`${item.language ?? ""} ${variant} ${lower}`);

  const nicknames = NICKNAMES.filter((n) => n.match.test(lower)).map((n) => n.words);
  nicknames.push(...LANGUAGES.filter((l) => l.match.test(language)).map((l) => l.words));
  if (item.kind === "sealed") {
    nicknames.push(...BILINGUAL.filter((b) => b.names.some((n) => lower.includes(n))).map((b) => b.words));
  }
  if (item.kind === "accessory") {
    // "Álbum e Toploader" junta duas coisas: quem busca toploader não quer fichário.
    const categories = ACCESSORY_CATEGORIES.filter((c) => c.match.test(item.name) && !c.short.includes(" e "));
    nicknames.push(...categories.map((c) => c.short));
    nicknames.push(...ACCESSORY_NICKNAMES.filter((n) => n.match.test(lower)).map((n) => n.words));
  }
  const codes = [item.set];
  if (item.kind === "single") {
    const card = plain(`${item.name} ${variant}`);
    nicknames.push(...CARD_NICKNAMES.filter((n) => n.match.test(card)).map((n) => n.words));
    codes.push(item.number, item.grade ?? "", variant);
    nicknames.push(setName(item.game, item.set) ?? "", item.grade ? "graduada graduado slab" : "");
  }
  const group = [item.kind === "accessory" ? "" : (GAME_NAMES[item.game] ?? item.gameLabel), KIND_WORDS[item.kind]];

  return {
    item,
    name: glue(name),
    fields: [
      ...codes.filter(Boolean).map((c) => ({ glued: glue(tokens(c)), weight: CODE })),
      ...nicknames.filter(Boolean).map((n) => ({ glued: glue(tokens(n)), weight: NICKNAME })),
      ...group.filter(Boolean).map((g) => ({ glued: glue(tokens(g)), weight: GROUP })),
    ],
    number: item.kind === "single" ? tokens(item.number) : [],
    words: [...name, ...nicknames.flatMap(tokens)],
    anyGame: item.kind === "accessory" && !NAMES_A_GAME.test(lower),
  };
}

/* ── Termo ─────────────────────────────────────────────────────── */

interface Word {
  glued: string;
  raw: string;
  /** "134/132": número da carta e total da coleção. */
  fraction?: string;
}

// Letras que, no catálogo, vêm grudadas num número: "OP18", "ST-36", "Vol.2". Com
// elas "op 18" vira um código só e não acha a carta 18 de outra coleção.
function codePrefixes(docs: Doc[]): Set<string> {
  const out = new Set<string>(["psa", "bgs", "cgc", "sgc", "tag"]);
  for (const { item } of docs) {
    const text = plain([item.name, item.set, item.kind === "single" ? item.number : ""].join(" "));
    for (const m of text.matchAll(/(?<![a-z\d])([a-z]{2,4})[-.]?\d/g)) {
      out.add(m[1]);
    }
  }
  return out;
}

// Código de carta colado, como sai de uma cópia: "op05069" é "OP05-069". Só com
// letras, 2 algarismos e 3 algarismos; o resto fica como está.
const GLUED_CODE = /^([a-z]{2,4})(\d{2})(\d{3})$/;

function unglue(word: string): string {
  const m = plain(word).match(GLUED_CODE);
  return m ? `${m[1]}${m[2]}-${m[3]}` : word;
}

function parse(term: string, prefixes: Set<string>): Word[] {
  const raw = term
    .split(/[\s,;+&"“”()]+/)
    .map(unglue)
    .filter((w) => tokens(w).length > 0);
  const joined: string[] = [];
  for (const w of raw) {
    const last = joined[joined.length - 1];
    if (last && /^\d/.test(w) && prefixes.has(plain(last))) {
      joined[joined.length - 1] = `${last} ${w}`;
    } else {
      joined.push(w);
    }
  }
  const kept = joined.filter((w) => !STOP.has(plain(w)));
  // G465: "protetor de carta" é sleeve. Ao lado de "protetor", "carta" só diz para
  // que serve; se ficasse, nenhum acessório teria a palavra e a busca daria vazio.
  const guard = kept.some((w) => PROTECTOR_WORD.test(plain(w)));
  return kept
    .filter((w) => !(guard && CARD_WORD.test(plain(w))))
    .map((w) => ({
      raw: w,
      glued: glue(tokens(w)).text,
      fraction: /^\d+\/\d+$/.test(w) ? tokens(w)[0] : undefined,
    }));
}

/* ── Nota ──────────────────────────────────────────────────────── */

function wordScore(word: Word, doc: Doc): number {
  let best = wordMatch(word.glued, doc.name) * NAME;
  for (const f of doc.fields) {
    if (f.weight > best) {
      best = Math.max(best, wordMatch(word.glued, f.glued) * f.weight);
    }
  }
  return best;
}

function docScore(words: Word[], doc: Doc): number {
  let sum = 0;
  let named = false;
  const fractions: Word[] = [];
  // Só o nome do jogo ("one piece") ainda precisa bater: o acessório não entra.
  const forGame = doc.anyGame && words.some((w) => !GAME_WORDS.has(w.glued));
  for (const word of words) {
    const score = wordScore(word, doc);
    if (score > 0) {
      sum += score;
      named ||= !word.fraction;
    } else if (word.fraction) {
      fractions.push(word);
    } else if (!(forGame && GAME_WORDS.has(word.glued))) {
      return 0;
    }
  }
  // O catálogo guarda muita carta sem o total ("167", e não "167/165"). O número
  // sozinho só vale junto do nome: "203/193" não pode trazer outra carta 203.
  for (const word of fractions) {
    if (!named || doc.number.length !== 1 || doc.number[0] !== word.fraction) {
      return 0;
    }
    sum += CODE;
  }
  const whole = glue(words.flatMap((w) => tokens(w.raw))).text;
  if (doc.name.text.startsWith(whole) && doc.name.ends.has(whole.length)) {
    sum += 30;
  }
  return sum;
}

interface Hit<T extends Product> {
  item: T;
  score: number;
}

function find<T extends Product>(words: Word[], docs: Doc<T>[]): Hit<T>[] {
  return docs
    .map((doc) => ({ item: doc.item, score: docScore(words, doc) }))
    .filter((h) => h.score > 0)
    .sort((a, b) => b.score - a.score);
}

/* ── Erro de digitação ─────────────────────────────────────────── */

const MIN_FIX = 5;

// Nomes de verdade a uma letra de outro: são personagens diferentes, não erro de
// escrita. Sem estoque, a busca diz que não achou, em vez de trocar o produto.
const REAL_NAMES = new Set(
  "nidorino nidorina nidoking nidoqueen latios latias mankey magneton magnezone plusle minun solrock lunatone bleach".split(" "),
);

// Letras trocadas, faltando, sobrando ou invertidas. Para cedo quando passa do limite.
function distance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) {
    return limit + 1;
  }
  let before: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        row[j] = Math.min(row[j], before[j - 2] + 1);
      }
    }
    if (Math.min(...row) > limit) {
      return limit + 1;
    }
    before = prev;
    prev = row;
  }
  return prev[b.length];
}

// Só mexe em palavra que o site não conhece, nem esgotada.
function fix(word: Word, docs: Doc[], vocabulary: Map<string, number>): string | undefined {
  const typed = plain(word.raw);
  if (!/^[a-z]{4,}$/.test(typed) || REAL_NAMES.has(typed) || docs.some((d) => wordScore(word, d) > 0)) {
    return undefined;
  }
  const limit = word.glued.length >= 8 ? 2 : 1;
  let best: { word: string; off: number; count: number } | undefined;
  for (const [known, count] of vocabulary) {
    // Com 4 letras, só a letra que faltou: "lufy" vira Luffy, "gato" não vira nada.
    if (known[0] !== word.glued[0] || (word.glued.length < MIN_FIX && known.length !== MIN_FIX)) {
      continue;
    }
    const off = distance(word.glued, known, limit);
    if (off <= limit && (!best || off < best.off || (off === best.off && count > best.count))) {
      best = { word: known, off, count };
    }
  }
  return best?.word;
}

function vocabularyOf(docs: Doc[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const doc of docs) {
    for (const w of new Set(doc.words)) {
      if (w.length >= MIN_FIX && !isNumber(w)) {
        out.set(w, (out.get(w) ?? 0) + 1);
      }
    }
  }
  return out;
}

/* ── Busca ─────────────────────────────────────────────────────── */

// Só o número da carta com o total: "199/165", "GG30/GG70", "TG10/TG30".
const NUMBER_ONLY = /^[a-z]{0,3}\d+\/[a-z]{0,3}\d+$/i;
const NUMBER_PAIR = /^([a-z]{0,3})(\d+)(?:\s+|\s*-\s*)([a-z]{0,3})(\d+)$/;

const MAX_PARTS = 3;

// Código de carta numa palavra só: "op09-001", "eb02-010", "st15-002". O que vem antes
// do hífen é a coleção (G505). "dp-13" fica de fora: a coleção não tem número.
const CARD_CODE = /^([a-z]{1,4}\d{1,3})-\d{1,3}[a-z]?$/;

export function searchCatalog(
  catalog: SearchCatalog,
  term: string,
  { exact = false }: { exact?: boolean } = {},
): SearchResult {
  const sealed = catalog.sealed.map(docOf);
  const singles = catalog.singles.map(docOf);
  const accessories = catalog.accessories.map(docOf);
  const live: Doc[] = [...sealed, ...singles, ...accessories];
  const gone: Doc[] = [...catalog.soldOut.singles, ...catalog.soldOut.sealed, ...catalog.soldOut.accessories].map(docOf);
  const all = [...live, ...gone];
  const prefixes = codePrefixes(all);

  const run = (words: Word[], corrected?: string): SearchResult => {
    const hits = {
      sealed: find(words, sealed),
      single: find(words, singles),
      accessory: find(words, accessories),
    };
    const kinds: SearchKind[] = ["sealed", "single", "accessory"];
    const order = kinds
      .filter((k) => hits[k].length > 0)
      .sort((a, b) => hits[b][0].score - hits[a][0].score);
    return {
      sealed: hits.sealed.map((h) => h.item),
      singles: hits.single.map((h) => h.item),
      accessories: hits.accessory.map((h) => h.item),
      total: hits.sealed.length + hits.single.length + hits.accessory.length,
      order,
      soldOut: order.length > 0 ? [] : find(words, gone).map((h) => h.item),
      corrected,
      parts: [],
    };
  };

  const words = parse(term, prefixes);
  if (words.length === 0) {
    return { sealed: [], singles: [], accessories: [], total: 0, order: [], soldOut: [], parts: [] };
  }
  const asTyped = run(words);
  if (asTyped.total > 0 || asTyped.soldOut.length > 0) {
    return asTyped;
  }
  const byNumber = (number: string, base: SearchResult): SearchResult => {
    const [left, right] = number.split("/").map(tokens);
    const same = (a: string[], b: string[]) => a.length === b.length && a.every((t, i) => t === b[i]);
    // A carta gravada só com o número ("199", "GG30") ou com o mesmo total. Com outro
    // total ("199/298") é de outra coleção: fica de fora.
    const matches = singles.filter((d) => same(d.number, left) || same(d.number, [...left, ...right]));
    // A carta da coleção daquele total vem antes (G820): "199/165" é o Charizard da 151.
    const total = right.length === 1 && isNumber(right[0]) ? Number(right[0]) : undefined;
    const ofThisSet = (d: Doc<Single>) =>
      same(d.number, [...left, ...right]) || (total !== undefined && setTotal(d.item.game, d.item.set) === total);
    const found = [...matches.filter(ofThisSet), ...matches.filter((d) => !ofThisSet(d))].map((d) => d.item);
    return { ...base, byNumber: { number: number.toUpperCase(), singles: found } };
  };
  // G820: "199 165" e "199-165" são "199/165". Só com o mesmo prefixo dos dois lados
  // ("GG30 GG70"): "op16 118" é a carta 118 da OP16. Se não acha carta nenhuma, fica
  // o termo como veio: "op01 op02" são duas coleções.
  const pair = plain(term).trim().match(NUMBER_PAIR);
  if (pair && pair[1] === pair[3]) {
    const number = `${pair[1]}${pair[2]}/${pair[3]}${pair[4]}`;
    const asNumber = run(parse(number, prefixes));
    if (asNumber.total > 0 || asNumber.soldOut.length > 0) {
      return asNumber;
    }
    const listed = byNumber(number, asNumber);
    if (listed.byNumber!.singles.length > 0) {
      return listed;
    }
  }
  if (words.length === 1 && NUMBER_ONLY.test(words[0].raw)) {
    return byNumber(words[0].raw, asTyped);
  }
  if (!exact) {
    // Primeiro com as palavras do que está à venda; sem resultado, com as do esgotado
    // também (G824): "alakasam" acha o Alakazam esgotado, que a tela mostra como tal.
    for (const [vocabulary, soldOutCounts] of [
      [vocabularyOf(live), false],
      [vocabularyOf(all), true],
    ] as const) {
      const fixes = words.map((w) => fix(w, all, vocabulary));
      if (fixes.some(Boolean)) {
        const fixed = words.map((w, i) => fixes[i] ?? w.raw).join(" ");
        const result = run(parse(fixed, prefixes), fixed);
        if (result.total > 0 || (soldOutCounts && result.soldOut.length > 0)) {
          return result;
        }
      }
    }
  }
  const code = words.length === 1 ? plain(words[0].raw).match(CARD_CODE) : null;
  if (code) {
    const set = parse(code[1], prefixes);
    if (live.some((d) => docScore(set, d) > 0)) {
      return { ...asTyped, parts: [code[1]], missingCode: { code: words[0].raw.toUpperCase(), set: code[1].toUpperCase() } };
    }
  }
  return { ...asTyped, parts: workingParts(words, live) };
}

// Termo inteiro sem resultado: os maiores pedaços dele que acham algo em estoque.
function workingParts(words: Word[], live: Doc[]): string[] {
  const out: string[] = [];
  const used = new Set<number>();
  for (let size = words.length - 1; size > 0; size -= 1) {
    for (let at = 0; at + size <= words.length && out.length < MAX_PARTS; at += 1) {
      const range = Array.from({ length: size }, (_, i) => at + i);
      if (range.some((i) => used.has(i))) {
        continue;
      }
      const part = range.map((i) => words[i]);
      if (live.some((d) => docScore(part, d) > 0)) {
        out.push(part.map((w) => w.raw).join(" "));
        range.forEach((i) => used.add(i));
      }
    }
  }
  return out;
}
