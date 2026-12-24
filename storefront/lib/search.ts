import { ACCESSORY_CATEGORIES } from "@/lib/accessory-guide";
import { GAME_NAMES } from "@/lib/games";
import { priceCap } from "@/lib/gift-search";
import { SEALED_COLLECTIONS } from "@/lib/sealed-guide";
import { SET_NAMES_SEARCH, sound, withAliases, withoutTcg } from "@/lib/search-terms";
import { baseCardName, setName } from "@/lib/sets";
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
   * G939: o nome acha, o número não ("charizard 201"). A lista é a do nome (`shown`), e a
   * tela avisa que o número não foi achado.
   */
  missingNumber?: { number: string; shown: string };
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
    // G1059: o começo vale só com 4 letras ou mais depois do fim da última palavra colada
    // ("charizarde" não é começo de "charizard ex"; "megaevol" é de "mega evolucao").
    const tail = word.match(/[a-z]+$/);
    const glued = Math.max(at, ...[...field.ends].filter((e) => e < at + word.length));
    if (tail && tail[0].length >= MIN_PREFIX && at + word.length - glued >= MIN_PREFIX) {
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
  { match: /\bluffy\b/, words: "monkey d luffy" },
  { match: /\(chn\)|\bchines/, words: "chines chinesa china chn" },
  // G441: "pre release" e "tin" são como o cliente chama o kit e a lata.
  { match: /pre.?lancamento|pre.?release/, words: "pre release prerelease pre lancamento" },
  { match: /\blatas?\b|\btins?\b/, words: "lata latas tin tins" },
];

// Lote 278 (E330): como o cliente chama o booster vendido sozinho. Só em selado, e só no
// pacote de um booster: Booster Box, display e case ficam de fora. O Blister Unitário é
// 1 booster no blister, então entra também.
const SEALED_NICKNAMES: { match: RegExp; words: string }[] = [
  { match: /^booster\b(?!\s*(box|display|case)\b)|^blister unitario\b/, words: "booster avulso pacotinho envelope" },
];

// Como o cliente chama o acessório (G440, G441). Só em acessório: "Shield" também é nome de
// coleção, e "Protector" é nome de carta.
const ACCESSORY_NICKNAMES: { match: RegExp; words: string }[] = [
  { match: /sleeve|shield/, words: "protetor protetores capa capas capinha capinhas" },
  { match: /toploader/, words: "protetor protetores" },
  // Dice Box guarda dado, não deck.
  { match: /central box|deck ?box|commander box/, words: "porta deck portadeck" },
];

// Apelidos que moram no nome ou na variante da carta ("Alternate Art" às vezes só
// está na variante).
const CARD_NICKNAMES: { match: RegExp; words: string }[] = [
  { match: /\balternate art\b/, words: "alt art" },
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
}

const NAME = 100;
const CODE = 70;
const NICKNAME = 40;
const GROUP = 20;

const KIND_WORDS: Record<SearchKind, string> = {
  // Lote 278 (E327): "cartinha" é carta. Sem isto a correção de escrita trocava por "capinha".
  single: "carta cartinha avulsa avulso single",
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
    nicknames.push(...SEALED_NICKNAMES.filter((n) => n.match.test(lower)).map((n) => n.words));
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
    // G838: "rivais predestinados" acha a DRI, que o site só conhece em inglês.
    nicknames.push(SET_NAMES_SEARCH[item.game]?.[item.set] ?? "");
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
  for (const word of words) {
    const score = wordScore(word, doc);
    if (score > 0) {
      sum += score;
      named ||= !word.fraction;
    } else if (word.fraction) {
      fractions.push(word);
    } else {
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
function fix(
  word: Word,
  docs: Doc[],
  vocabulary: Map<string, number>,
  sounds: Map<string, { word: string; count: number }>,
): string | undefined {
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
  // G864 (E364): sem nada a 1 ou 2 letras, a palavra que soa igual ("xarizard", "pikaxu",
  // "esquirtle", "mewtu", "lufi", "zorro"). Só o som inteiro igual, nunca parecido.
  return best?.word ?? sounds.get(sound(word.glued))?.word;
}

// O som de cada palavra do estoque com 4 letras ou mais ("zoro" entra), a mais comum primeiro.
function soundsOf(vocabulary: Map<string, number>): Map<string, { word: string; count: number }> {
  const out = new Map<string, { word: string; count: number }>();
  for (const [word, count] of vocabulary) {
    const key = sound(word);
    if ((out.get(key)?.count ?? 0) < count) {
      out.set(key, { word, count });
    }
  }
  return out;
}

function vocabularyOf(docs: Doc[], min = MIN_FIX): Map<string, number> {
  const out = new Map<string, number>();
  for (const doc of docs) {
    for (const w of new Set(doc.words)) {
      if (w.length >= min && !isNumber(w)) {
        out.set(w, (out.get(w) ?? 0) + 1);
      }
    }
  }
  return out;
}

/* ── Busca ─────────────────────────────────────────────────────── */

// Só o número da carta com o total: "199/165", "GG30/GG70", "TG10/TG30".
const NUMBER_ONLY = /^[a-z]{0,3}\d+\/[a-z]{0,3}\d+$/i;

const MAX_PARTS = 3;

export function searchCatalog(
  catalog: SearchCatalog,
  term: string,
  { exact = false }: { exact?: boolean } = {},
): SearchResult {
  // Design 21/12 (G935): "tcg charizard" é "charizard"; "tcg" só diz que é o jogo.
  term = withoutTcg(term) ?? term;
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
  if (asTyped.total > 0) {
    return asTyped;
  }
  const vocabulary = vocabularyOf(live);
  // Lote busca 21/12: o mesmo pedido em outras palavras, antes do esgotado. "mega evolução"
  // é "megaevolucao" (G936); "sir", "bb", "tripack", "dourada" são apelidos (G864).
  const other = otherWording(words, vocabulary);
  const reworded = other === undefined ? undefined : parse(other, prefixes);
  if (reworded) {
    const result = run(reworded);
    if (result.total > 0) {
      return result;
    }
  }
  if (asTyped.soldOut.length > 0) {
    return asTyped;
  }
  if (words.length === 1 && NUMBER_ONLY.test(words[0].raw)) {
    const [left, right] = words[0].raw.split("/").map(tokens);
    const same = (a: string[], b: string[]) => a.length === b.length && a.every((t, i) => t === b[i]);
    // A carta gravada só com o número ("199", "GG30") ou com o mesmo total. Com outro
    // total ("199/298") é de outra coleção: fica de fora.
    const found = singles
      .filter((d) => same(d.number, left) || same(d.number, [...left, ...right]))
      .map((d) => d.item);
    return { ...asTyped, byNumber: { number: words[0].raw.toUpperCase(), singles: found } };
  }
  let current = reworded ?? words;
  if (!exact) {
    const sounds = soundsOf(vocabularyOf(live, 4));
    const fixes = current.map((w) => fix(w, all, vocabulary, sounds));
    if (fixes.some(Boolean)) {
      const fixed = current.map((w, i) => fixes[i] ?? w.raw).join(" ");
      current = parse(fixed, prefixes);
      const result = run(current, fixed);
      if (result.total > 0) {
        return result;
      }
    }
  }
  // G939: "charizard 201" sem a carta 201 mostra os Charizard, com o aviso do número.
  // G939: número de nome de produto ("etb 151"), número com o total de outra carta
  // ("pikachu 167/165") e frase de preço continuam como antes.
  const number = priceCap(term) === undefined ? withoutNumber(current) : undefined;
  if (number && !all.some((d) => numberTaken(number.word, d))) {
    const result = run(number.rest);
    if (result.total > 0) {
      return { ...result, missingNumber: { number: number.raw, shown: number.rest.map((w) => w.raw).join(" ") } };
    }
  }
  return { ...asTyped, parts: workingParts(words, live) };
}

// Palavras separadas que no estoque são uma só ("mega evolucao" é "megaevolucao") e os
// apelidos. Undefined quando não muda nada.
function otherWording(words: Word[], vocabulary: Map<string, number>): string | undefined {
  const joined: string[] = [];
  for (const { raw } of words) {
    const last = joined[joined.length - 1];
    const glued = last === undefined ? "" : plain(last + raw);
    if (/^[a-z]+$/.test(glued) && vocabulary.has(glued)) {
      joined[joined.length - 1] = last + raw;
    } else {
      joined.push(raw);
    }
  }
  const text = joined.join(" ");
  const out = withAliases(text) ?? text;
  return plain(out) === plain(words.map((w) => w.raw).join(" ")) ? undefined : out;
}

// O número está no nome de um produto ("etb 151") ou, com o total, é de outra carta
// ("pikachu 167/165", do Ivysaur): não vira aviso.
function numberTaken(word: Word, doc: Doc): boolean {
  return doc.words.includes(word.glued) || (word.fraction !== undefined && doc.number[0] === word.fraction);
}

// Um só número solto (com ou sem o total) junto de outras palavras.
function withoutNumber(words: Word[]): { raw: string; word: Word; rest: Word[] } | undefined {
  const numbers = words.filter((w) => /^\d+$/.test(w.raw) || w.fraction);
  if (numbers.length !== 1 || words.length < 2) {
    return undefined;
  }
  return { raw: numbers[0].raw, word: numbers[0], rest: words.filter((w) => w !== numbers[0]) };
}

// Quem busca um presente não tem produto em mente: sem resultado, vai para o guia (G306).
const GIFT_WORD = /^(presentes?|presentear|natal|natalin[oa]s?)$/;

/** "presente", "presente até 100 reais", "kit de Natal". */
export function isGiftSearch(term: string): boolean {
  return (plain(term).match(/[a-z]+/g) ?? []).some((w) => GIFT_WORD.test(w));
}

// Termo inteiro sem resultado: os maiores pedaços dele que acham algo em estoque.
function workingParts(words: Word[], live: Doc[]): string[] {
  // Número solto no meio de outras palavras acharia uma carta qualquer (G306). Só vale o que
  // é palavra do nome ou da coleção de um produto em estoque ("etb 151"), sem o que vem entre
  // parênteses: número da carta, "(100 Unidades)".
  const digits = words.map((w) => /^\d+$/.test(w.raw));
  const onlyNumbers = digits.every(Boolean);
  const named = new Set(
    live.flatMap(({ item }) => `${baseCardName(item.name)} ${setName(item.game, item.set) ?? ""}`.split(/\s+/)),
  );
  // "até 30", "por 30", "R$ 30" e "30 reais" são preço, mesmo com os 30 Anos no estoque.
  const price = words.map(
    (_, i) =>
      digits[i] &&
      (/^(ate|por|r\$)$/.test(plain(words[i - 1]?.raw ?? "")) || /^rea(l|is)$/.test(plain(words[i + 1]?.raw ?? ""))),
  );
  const out: string[] = [];
  const used = new Set<number>();
  for (let size = words.length - 1; size > 0; size -= 1) {
    for (let at = 0; at + size <= words.length && out.length < MAX_PARTS; at += 1) {
      const range = Array.from({ length: size }, (_, i) => at + i);
      if (range.some((i) => used.has(i) || price[i])) {
        continue;
      }
      const part = range.map((i) => words[i]);
      if (!onlyNumbers && range.every((i) => digits[i]) && !part.every((w) => named.has(w.raw))) {
        continue;
      }
      if (live.some((d) => docScore(part, d) > 0)) {
        out.push(part.map((w) => w.raw).join(" "));
        range.forEach((i) => used.add(i));
      }
    }
  }
  return out;
}
