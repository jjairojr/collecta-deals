import { ACCESSORY_CATEGORIES } from "@/lib/accessory-guide";
import { GAME_NAMES } from "@/lib/games";
import { SEALED_COLLECTIONS } from "@/lib/sealed-guide";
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
   * Só quando o termo inteiro acha só esgotado: a primeira parte dele que acha produto em
   * estoque, com o que ela acha, na ordem da busca dela (G1004). `kinds` são os tipos
   * que ela acha.
   */
  inStock?: { part: string; items: Product[]; kinds: SearchKind[] };
  /** Só quando o termo não acha nada em estoque: o jogo da busca, se um decide (G1006). */
  game?: string;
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

// G1007 (Designer, 23/12): só One Piece. "Parallel" é o nome da Bandai; na One Piece a loja
// chama de Alternate Art a mesma carta. "Eneru" é o nome japonês da Enel. Pokémon não ganha
// "paralela".
const ONE_PIECE_NICKNAMES: { match: RegExp; words: string }[] = [
  { match: /\bparallel\b/, words: "parallel paralela paralelo alt art arte alternativa" },
  { match: /\balternate art\b/, words: "parallel paralela paralelo" },
  { match: /\benel\b/, words: "eneru" },
];

const LANGUAGES: { match: RegExp; words: string }[] = [
  { match: /\bjp\b|\bjap|\bjapon/, words: "japones japonesa japao jap jp" },
  { match: /\ben\b|\bing\b|\bingles/, words: "ingles inglesa ing en" },
  { match: /\bpt\b|\bport\b|\bportug/, words: "portugues portuguesa port pt br" },
];

// G997 (E409): a variante da carta em português, numa tabela à parte. A G506 (lote 158,
// fora desta base) liga SIR e IR a "ilustração rara" em CARD_NICKNAMES; juntas, o
// apelido só se repete, sem mudar o resultado.
const CARD_NICKNAMES_PT: { match: RegExp; words: string }[] = [
  { match: /\balternate art\b/, words: "arte alternativa" },
  { match: /\billustration rare\b/, words: "ilustracao rara" },
  { match: /\bspecial illustration\b/, words: "ilustracao especial" },
];

// Como o cliente chama a coleção ou a carta, só na busca: o título e o rótulo não mudam.
// G998 (E410): a MEW é "Scarlet & Violet—151" (tcg.pokemon.com/en-us/expansions/151) e
// "Escarlate e Violeta — 151" (tcg.pokemon.com/pt-br/expansions/151), lidos em 23/12.
// G997: o líder ST21-001 é a "Gear 5 Monkey.D.Luffy" do deck oficial GEAR5
// (en.onepiece-cardgame.com/products/decks/st21.php, 23/12). Só ele: o nome do deck
// segue fora da busca (E184), senão "gear 5" traria o deck inteiro.
const SET_NICKNAMES: { game: string; set: string; number?: RegExp; words: string }[] = [
  { game: "pokemon", set: "MEW", words: "sv 151 scarlet violet 151 escarlate violeta 151" },
  { game: "onepiece", set: "ST21", number: /^st-?21-001\b/i, words: "gear 5" },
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
  /** Campos do mais forte para o mais fraco, depois do nome. `set` marca o código da coleção. */
  fields: { glued: Glued; weight: number; set?: boolean }[];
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
    nicknames.push(...CARD_NICKNAMES_PT.filter((n) => n.match.test(card)).map((n) => n.words));
    if (item.game === "onepiece") {
      nicknames.push(...ONE_PIECE_NICKNAMES.filter((n) => n.match.test(card)).map((n) => n.words));
    }
    const set = item.set.replace(/-/g, "").toUpperCase();
    nicknames.push(
      ...SET_NICKNAMES.filter((n) => n.game === item.game && n.set === set && (!n.number || n.number.test(item.number))).map(
        (n) => n.words,
      ),
    );
    codes.push(item.number, item.grade ?? "", variant);
    nicknames.push(setName(item.game, item.set) ?? "", item.grade ? "graduada graduado slab" : "");
  }
  const group = [item.kind === "accessory" ? "" : (GAME_NAMES[item.game] ?? item.gameLabel), KIND_WORDS[item.kind]];

  return {
    item,
    name: glue(name),
    fields: [
      ...codes.flatMap((c, i) => (c ? [{ glued: glue(tokens(c)), weight: CODE, set: i === 0 }] : [])),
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
  /** G1008: nome de carta que é também código de coleção ("mew"), fora de jeito de código. */
  nameOnly?: boolean;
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

// G391 (Designer, 23/12): colado ou com hífen dá o mesmo que separado. "MEW199" e "MEW-199"
// são "mew 199"; "MEW-199/165" é "mew 199/165". Só separa quando a esquerda é um código de
// coleção só de letras que existe no catálogo e a direita é só número: "sv8", "ex8",
// "pikachu-25" e "charizard-ex" ficam como estão. "OP05-069" já é o código da carta.
const SET_AND_NUMBER = /^([a-z]{2,})-?(\d+(?:\/\d+)?)$/;
// Com hífen, vale também o código de coleção com algarismo: "SV8-25" é "sv8 25". Colado
// ("sv825") não, porque não dá para saber onde o código acaba.
const DIGIT_SET_AND_NUMBER = /^([a-z]+\d[a-z\d]*)-(\d+(?:\/\d+)?)$/;

interface SetCodes {
  /** Só letras: "mew", "obf". */
  letters: Set<string>;
  /** Com algarismo: "sv8", "op05". */
  digits: Set<string>;
}

function splitSet(word: string, sets: SetCodes): string[] {
  const w = plain(word);
  const m = w.match(SET_AND_NUMBER);
  if (m && sets.letters.has(m[1])) {
    return [m[1], m[2]];
  }
  const d = w.match(DIGIT_SET_AND_NUMBER);
  return d && sets.digits.has(d[1]) ? [d[1], d[2]] : [word];
}

// Códigos de coleção como o catálogo grava. "OP05-069" também separa em "op05 069", e a
// busca dá a mesma carta: o teste confere nos números com hífen do catálogo de teste.
function setCodesOf(docs: Doc[]): SetCodes {
  const letters = new Set<string>();
  const digits = new Set<string>();
  for (const { item } of docs) {
    const c = plain(item.set).replace(/[^a-z\d]/g, "");
    if (/^[a-z]+$/.test(c)) {
      letters.add(c);
    } else if (/^[a-z]+\d[a-z\d]*$/.test(c)) {
      digits.add(c);
    }
  }
  return { letters, digits };
}

function parse(term: string, prefixes: Set<string>, sets: SetCodes): Word[] {
  const raw = term
    .split(/[\s,;+&"“”()]+/)
    .map(unglue)
    .flatMap((w) => splitSet(w, sets))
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

// G1008 (Designer, 23/12): "mew" é nome de carta e código da coleção MEW. Só casa o código
// quando vem como código: sozinho no termo, com o número logo depois ("mew 199") ou colado
// ("MEW199", que a G391 separa em "mew 199"). "mew ex 151" não traz o Charizard da MEW.
function asCode(words: Word[], nameCodes: Set<string>): Word[] {
  return words.map((w, i) => ({
    ...w,
    nameOnly: words.length > 1 && nameCodes.has(w.glued) && !isNumber(words[i + 1]?.glued ?? ""),
  }));
}

// Códigos de coleção só de letras que também são palavra do nome de uma carta.
function nameCodesOf(docs: Doc[], sets: Set<string>): Set<string> {
  const out = new Set<string>();
  for (const { item } of docs) {
    if (item.kind === "single") {
      tokens(baseCardName(item.name)).forEach((t) => sets.has(t) && out.add(t));
    }
  }
  return out;
}

/* ── Nota ──────────────────────────────────────────────────────── */

function wordScore(word: Word, doc: Doc): number {
  let best = wordMatch(word.glued, doc.name) * NAME;
  for (const f of doc.fields) {
    if (f.weight > best && !(word.nameOnly && f.set)) {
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
function fix(word: Word, docs: Doc[], vocabulary: Map<string, number>, short: Map<string, number>): string | undefined {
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
  return best?.word ?? fixShort(word.glued, short);
}

// G1005: nome de carta com 3 ou 4 letras (Nami, Law, Uta, Ace, Mew), só com a letra que
// sobrou: "nammi" vira Nami. Letra trocada não: "sapo" não vira Sabo. Só quando nenhuma
// palavra maior serve, para não mudar a correção de hoje.
function fixShort(typed: string, short: Map<string, number>): string | undefined {
  let best: { word: string; count: number } | undefined;
  for (const [known, count] of short) {
    if (
      known[0] === typed[0] &&
      typed.length === known.length + 1 &&
      distance(typed, known, 1) <= 1 &&
      (!best || count > best.count)
    ) {
      best = { word: known, count };
    }
  }
  return best?.word;
}

function shortNamesOf(docs: Doc[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const { item } of docs) {
    if (item.kind !== "single") {
      continue;
    }
    for (const w of new Set(tokens(baseCardName(item.name)))) {
      if (/^[a-z]{3,4}$/.test(w)) {
        out.set(w, (out.get(w) ?? 0) + 1);
      }
    }
  }
  return out;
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
// O número com o total no nome da carta: "Iron Leaves ex (#025/162)".
const NAME_FRACTION = /(?<![a-z\d])#?([a-z]{0,3}\d+)\s*\/\s*([a-z]{0,3}\d+)(?![a-z\d])/i;
// O jogo em que a carta muitas vezes vem só com o número ("167", e não "167/165").
const TOTAL_OFTEN_MISSING = "pokemon";

const MAX_PARTS = 3;

/* ── Jogo da busca (G1006) ─────────────────────────────────────── */

// Regra do Designer (design.md, "Lote 303"), nesta ordem: 1) nome do jogo no termo; 2) código
// de coleção ("op18", "st-21", "sv9"); 3) a primeira palavra que acha produto, em estoque ou
// esgotado, com pelo menos 2/3 de um jogo só. Palavra de produto não decide e passa a vez.
// Só conta palavra inteira (com apelido); acessório fica fora da conta.
// O nome do jogo é o id ("onepiece") ou o nome por extenso ("One Piece").
const GAME_WORDS = Object.entries(GAME_NAMES).flatMap(([game, name]) => [tokens(game), tokens(name)].map((t) => ({ game, t })));

const PRODUCT_WORDS = new Set("booster box display deck lata tin blister etb kit starter sleeve inicial".split(" "));

interface SearchGame {
  game: string;
  /** A palavra do termo que decidiu (passo 3). */
  word?: Word;
}

function oneGame(games: string[]): string | undefined {
  const count = new Map<string, number>();
  games.forEach((g) => count.set(g, (count.get(g) ?? 0) + 1));
  return [...count].find(([, n]) => n * 3 >= games.length * 2)?.[0];
}

function gameOf(words: Word[], docs: Doc[]): SearchGame | undefined {
  const products = docs.filter((d) => d.item.kind !== "accessory");
  const typed = words.flatMap((w) => tokens(w.raw));
  for (const { game, t: want } of GAME_WORDS) {
    if (typed.some((_, at) => want.every((t, i) => typed[at + i] === t))) {
      return { game };
    }
  }
  for (const w of words) {
    const prefix = w.glued.match(/^([a-z]{2,4})\d/)?.[1];
    if (prefix === undefined) {
      continue;
    }
    const coded = products.filter(({ item }) =>
      [...plain(`${item.set} ${item.kind === "single" ? item.number : ""}`).matchAll(/(?<![a-z\d])([a-z]{2,4})[-.]?\d/g)].some(
        (m) => m[1] === prefix,
      ),
    );
    const game = oneGame(coded.map((d) => d.item.game));
    if (game) {
      return { game };
    }
  }
  for (const w of words) {
    const want = tokens(w.raw);
    if (want.every((t) => PRODUCT_WORDS.has(t))) {
      continue;
    }
    const game = oneGame(products.filter((d) => want.every((t) => d.words.includes(t))).map((d) => d.item.game));
    if (game) {
      return { game, word: w };
    }
  }
  return undefined;
}

/** O jogo do termo como foi digitado, sem correção (G1006). Para os testes e a página. */
export function searchGame(catalog: SearchCatalog, term: string): string | undefined {
  const { soldOut } = catalog;
  const docs = [catalog.sealed, catalog.singles, catalog.accessories, soldOut.singles, soldOut.sealed, soldOut.accessories]
    .flat()
    .map(docOf);
  return gameOf(parse(term, codePrefixes(docs), setCodesOf(docs)), docs)?.game;
}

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
  const sets = setCodesOf(all);
  const nameCodes = nameCodesOf(all, sets.letters);
  const read = (text: string) => asCode(parse(text, prefixes, sets), nameCodes);
  // Sem parte que acha estoque do jogo, a palavra que decidiu o jogo vira sugestão quando acha
  // um esgotado dele: "roger manga" sugere "roger", que leva à tela de esgotado (G1006).
  const partsOf = (list: Word[], game?: SearchGame): string[] => {
    const parts = workingParts(list, live, nameCodes, game?.game);
    if (parts.length > 0 || game?.word === undefined) {
      return parts;
    }
    const word = asCode([game.word], nameCodes);
    return gone.some((d) => d.item.game === game.game && docScore(word, d) > 0) ? [game.word.raw] : [];
  };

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

  const words = read(term);
  if (words.length === 0) {
    return { sealed: [], singles: [], accessories: [], total: 0, order: [], soldOut: [], parts: [] };
  }
  const asTyped = run(words);
  if (asTyped.total > 0) {
    return asTyped;
  }
  const typedGame = gameOf(words, all);
  if (asTyped.soldOut.length > 0) {
    // G1004 (Designer, 23/12): o esgotado não esconde o que está em estoque. "starter deck
    // luffy" acha o ST-31 esgotado e, pela parte "starter deck", os Decks Iniciais.
    const game = typedGame?.game;
    const [part] = workingParts(words, live, nameCodes, game);
    if (part === undefined) {
      return { ...asTyped, game };
    }
    const found = run(read(part));
    const listOf: Record<SearchKind, Product[]> = {
      sealed: found.sealed,
      single: found.singles,
      accessory: found.accessories,
    };
    return { ...asTyped, game, inStock: { part, items: found.order.flatMap((k) => listOf[k]), kinds: found.order } };
  }
  if (words.length === 1 && NUMBER_ONLY.test(words[0].raw)) {
    const [left, right] = words[0].raw.split("/").map(tokens);
    const same = (a: string[], b: string[]) => a.length === b.length && a.every((t, i) => t === b[i]);
    // A carta com o total certo, no número ou no nome, já saiu na busca acima. Aqui fica
    // a carta gravada só com o número ("199", "GG30"). Com outro total ("199/298") é de
    // outra coleção: fica de fora.
    // G999: o total às vezes só está no nome ("Iron Leaves ex (#025/162)", número "025").
    // Com outro total no nome, também sai. Sem total no número nem no nome, só fica carta
    // Pokémon, o jogo em que o cadastro guarda muita carta sem o total. Nos outros o total
    // vem no número quando a carta tem ("051/219", Riftbound): "Esteemed Hierophant 25"
    // não é a 025/165.
    const totalInName = (d: Doc<Single>) => {
      const m = d.item.name.match(NAME_FRACTION);
      return m !== null && same(tokens(m[1]), left);
    };
    const fits = (d: Doc<Single>) =>
      same(d.number, left) && d.item.game === TOTAL_OFTEN_MISSING && !totalInName(d);
    const found = singles.filter(fits).map((d) => d.item);
    return { ...asTyped, game: typedGame?.game, byNumber: { number: words[0].raw.toUpperCase(), singles: found } };
  }
  if (!exact) {
    const vocabulary = vocabularyOf(live);
    const short = shortNamesOf(live);
    const fixes = words.map((w) => fix(w, all, vocabulary, short));
    if (fixes.some(Boolean)) {
      const fixed = words.map((w, i) => fixes[i] ?? w.raw).join(" ");
      const fixedWords = read(fixed);
      const result = run(fixedWords, fixed);
      if (result.total > 0) {
        return result;
      }
      // Lote 296 (Designer, 23/12): corrigiu e mesmo assim deu 0, as partes saem da frase
      // corrigida: "lufy gear 5" sugere "luffy". O texto da tela não muda. O jogo também.
      const game = gameOf(fixedWords, all);
      return { ...asTyped, game: game?.game, parts: partsOf(fixedWords, game) };
    }
  }
  return { ...asTyped, game: typedGame?.game, parts: partsOf(words, typedGame) };
}

// Quem busca um presente não tem produto em mente: sem resultado, vai para o guia (G306).
const GIFT_WORD = /^(presentes?|presentear|natal|natalin[oa]s?)$/;

/** "presente", "presente até 100 reais", "kit de Natal". */
export function isGiftSearch(term: string): boolean {
  return (plain(term).match(/[a-z]+/g) ?? []).some((w) => GIFT_WORD.test(w));
}

// Número curto que é nome de coleção à venda, como o "151" (Designer, 23/12): a busca "30"
// traz a Celebração de 30 Anos. Só o "30" exato: "030", "30/165" e "300" ficam fora.
const SET_NUMBERS = ["30"];

// Termo inteiro sem resultado: os maiores pedaços dele que acham algo em estoque. Com o jogo
// da busca, sai o pedaço cujos achados em estoque não têm nenhum dele (G1006): "umbreon alt
// art" não sugere "alt art", que só acha One Piece.
function workingParts(words: Word[], live: Doc[], nameCodes: Set<string>, game?: string): string[] {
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
      // Lote 296: com letras no termo, número de 1 ou 2 algarismos não vira sugestão sozinho
      // ("gear 5" não sugere "5", que acha 49 produtos sem relação). O "151" fica, e o "30"
      // de SET_NUMBERS também.
      if (
        !onlyNumbers &&
        range.every((i) => digits[i]) &&
        part.some((w) => w.raw.length <= 2 && !SET_NUMBERS.includes(w.raw))
      ) {
        continue;
      }
      const coded = asCode(part, nameCodes);
      const found = live.filter((d) => docScore(coded, d) > 0);
      if (found.length === 0) {
        continue;
      }
      // A parte de outro jogo sai com as palavras dela: sem "alt art", nem "art" sozinho.
      if (game === undefined || found.some((d) => d.item.game === game)) {
        out.push(part.map((w) => w.raw).join(" "));
      }
      range.forEach((i) => used.add(i));
    }
  }
  return out;
}
