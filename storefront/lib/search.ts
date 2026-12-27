import { ACCESSORY_CATEGORIES } from "@/lib/accessory-guide";
import { GAME_NAMES } from "@/lib/games";
import { graderOf } from "@/lib/grade";
import { SEALED_COLLECTIONS } from "@/lib/sealed-guide";
import { baseCardName, hasPrintedTotals, printedTotal, setCodes, setName } from "@/lib/sets";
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
  /** Número de carta com zero na frente ("025") quando o termo não acha nada (G1075). */
  missingCardNumber?: string;
  /**
   * Só quando o termo é só um número com o total ("199/165", "GG30/GG70") e não acha
   * nada: as cartas em estoque com aquele número, de qualquer coleção. A regra fica: o
   * número sozinho não entra no resultado; a tela mostra estas cartas à parte (G390).
   * `number` é o termo como foi digitado, em maiúscula. As `sameTotal` primeiras são da
   * coleção pedida (total igual), G616.
   */
  byNumber?: { number: string; singles: Single[]; sameTotal: number };
}

/* ── Texto ─────────────────────────────────────────────────────── */

// G1182: "tcg" e "game" vêm de "Pokémon TCG" e "One Piece Card Game", que quase nenhum nome
// de produto traz. Sem isto, "pokemon tcg" e "riftbound tcg" davam zero.
const STOP = new Set(["de", "da", "do", "das", "dos", "e", "em", "com", "para", "pra", "a", "o", "as", "os", "the", "of", "tcg", "game"]);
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

// G1075: o "25" de "25th" ou de "25 anos" é aniversário, não número de carta. O "30C"
// é o código da 30th Celebration.
const ANNIVERSARY = /^(st|nd|rd|th|ano)/;

function anniversary(field: Glued, end: number): boolean {
  const rest = field.text.slice(end);
  const m = rest.match(ANNIVERSARY);
  return (!!m && field.ends.has(end + m[0].length)) || rest === "c";
}

// Palavra inteira vale mais que começo de palavra. O começo só conta com 4 letras ou
// mais: "mew" não traz Mewtwo, "chari" traz Charizard. Número é sempre inteiro.
// `card`: número digitado com zero na frente ("025"), que é sempre número de carta.
function wordMatch(word: string, field: Glued, card = false): number {
  let best = 0;
  for (let at = field.text.indexOf(word); at >= 0; at = field.text.indexOf(word, at + 1)) {
    if (!field.starts.has(at)) {
      continue;
    }
    if (field.ends.has(at + word.length)) {
      if (card && anniversary(field, at + word.length)) {
        continue;
      }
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
  // G1183: em inglês a coleção é "30th Celebration".
  { match: /\b30 anos\b/, words: "30th celebration" },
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
// G1100: a sigla da nota ("PSA" de "PSA 10") vale mais que a mesma sigla no nome. Quem
// busca "carta psa" quer a slab, não a carta crua de uma promo com PSA no nome.
const GRADER = NAME + 10;
const CODE = 70;
const NICKNAME = 40;
const GROUP = 20;

const KIND_WORDS: Record<SearchKind, string> = {
  // Lote 278 (E327): "cartinha" é carta. Sem isto a correção de escrita trocava por "capinha".
  single: "carta cartinha avulsa avulso single",
  sealed: "selado lacrado",
  accessory: "acessorio",
};

// "EustassCaptainKid" e "TopLoader" escondem as palavras no meio.
function nameTokens(item: Product): string[] {
  return tokens(item.name.replace(/([a-z])([A-Z])/g, "$1 $2"));
}

// G1240: o código da promo que só está no endereço do selado ("...-p-159-..."). Só o
// formato de código de One Piece, para não pegar número solto do endereço.
const SLUG_CODE = /(?:^|-)((?:p|op\d{2}|st\d{2}|eb\d{2}|prb\d{2})-\d{3})(?=-|$)/;

function docOf<T extends Product>(item: T): Doc<T> {
  const name = nameTokens(item);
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
  if (item.kind === "sealed") {
    codes.push(item.slug.match(SLUG_CODE)?.[1] ?? "");
  }
  const graders = item.kind === "single" && item.grade ? [graderOf(item.grade)] : [];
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
      ...graders.map((g) => ({ glued: glue(tokens(g)), weight: GRADER })),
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
  /** "025": só o número, com zero na frente (G1075). */
  card?: boolean;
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
    // G1239: "op09 009" é o código "OP09-009", como "op09-009" e "op09009".
    const code = last?.match(/^([a-z]{2,4})-?(\d{2})$/i);
    if (last && /^\d/.test(w) && prefixes.has(plain(last))) {
      joined[joined.length - 1] = `${last} ${w}`;
    } else if (code && prefixes.has(plain(code[1])) && /^\d{3}$/.test(w)) {
      joined[joined.length - 1] = `${code[1]}${code[2]}-${w}`;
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
      card: /^#?0\d+$/.test(w),
    }));
}

// G307: como o fã brasileiro chama os Yonkou de One Piece. Só a frase inteira vale, e vira o
// nome da carta antes da busca. As palavras soltas ("branca", "negra", "ruivo", "white") não
// entram no produto nem na correção: "deck box branca" segue virando "deck box branco".
const PHRASES: { words: string[]; name: string }[] = [
  { words: ["barba", "branca"], name: "edward newgate" },
  { words: ["whitebeard"], name: "edward newgate" },
  { words: ["barba", "negra"], name: "marshall teach" },
  { words: ["blackbeard"], name: "marshall teach" },
  { words: ["shanks", "ruivo"], name: "shanks" },
  { words: ["akagami"], name: "shanks" },
];

function phrases(term: string): string {
  const raw = term.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < raw.length; ) {
    const hit = PHRASES.find((p) => p.words.every((w, k) => plain(raw[i + k] ?? "") === w));
    out.push(hit ? hit.name : raw[i]);
    i += hit ? hit.words.length : 1;
  }
  return out.join(" ");
}

/* ── Nota ──────────────────────────────────────────────────────── */

function wordScore(word: Word, doc: Doc): number {
  let best = wordMatch(word.glued, doc.name, word.card) * NAME;
  for (const f of doc.fields) {
    if (f.weight > best) {
      best = Math.max(best, wordMatch(word.glued, f.glued, word.card) * f.weight);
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
    // G625: no empate, a palavra de 5 letras ou mais ganha do nome de 4. "zoruo" segue
    // virando Zorua e "beloa" segue virando "below", como antes (ACEITE-676).
    const longer = (w: string) => (w.length >= MIN_FIX ? 1 : 0);
    const wins =
      !best ||
      off < best.off ||
      (off === best.off &&
        (longer(known) > longer(best.word) || (longer(known) === longer(best.word) && count > best.count)));
    if (off <= limit && wins) {
      best = { word: known, off, count };
    }
  }
  return best?.word;
}

// G625: palavras de 4 letras de nome de carta que não são nome de personagem. Ficam fora
// da correção: "zorro" vira Zoro, mas "calma" não vira Calm Mind.
const COMMON_SHORT = new Set(
  (
    "mega pack vmax swsh team iron sand gift side ball fire last wind fury from mind soul rare pray your sail " +
    "that most miss lead hack card full will wing dark moon bone blue wall defy helm wild claw tool gray past " +
    "tomb rage tome meek mask wolf horn disc roar gust monk dune dame calm time body mage rune star live dual " +
    "holo foil case mini selo deck lote capa lata game play gold king lord rock fist edge tail land " +
    // Nome de verdade, mas a uma letra de palavra comum: "massa", "áudio", "porco".
    "masa adio poro"
  ).split(" "),
);

function vocabularyOf(docs: Doc[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const doc of docs) {
    // G625: nome de 4 letras só de carta avulsa ("Zoro", "Nami", "Koby"), para a pessoa que
    // escreve com uma letra a mais achar a carta.
    const short =
      doc.item.kind === "single"
        ? nameTokens(doc.item).filter((w) => w.length === MIN_FIX - 1 && !COMMON_SHORT.has(w) && !REAL_NAMES.has(w))
        : [];
    for (const w of new Set(short)) {
      out.set(w, (out.get(w) ?? 0) + 1);
    }
    // G1184: o nome do jogo colado ("onepiece"), para "onepice" achar One Piece. Só jogo com
    // produto à venda: jogo que a loja não tem segue sem resultado.
    const game = doc.item.kind === "accessory" ? undefined : GAME_NAMES[doc.item.game];
    const words = game ? [...doc.words, glue(tokens(game)).text] : doc.words;
    for (const w of new Set(words)) {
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

const MAX_PARTS = 3;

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

  const words = parse(phrases(term), prefixes);
  if (words.length === 0) {
    return { sealed: [], singles: [], accessories: [], total: 0, order: [], soldOut: [], parts: [] };
  }
  const asTyped = run(words);
  if (asTyped.total > 0 || asTyped.soldOut.length > 0) {
    return asTyped;
  }
  if (words.length === 1 && NUMBER_ONLY.test(words[0].raw)) {
    const [left, right] = words[0].raw.split("/").map(tokens);
    const same = (a: string[], b: string[]) => a.length === b.length && a.every((t, i) => t === b[i]);
    // A carta gravada só com o número ("199", "GG30") ou com o mesmo total. Com outro
    // total ("199/298") é de outra coleção: fica de fora.
    const found = singles.filter((d) => same(d.number, left) || same(d.number, [...left, ...right]));
    // G616: primeiro a de total igual (gravado na carta ou o impresso da coleção), depois a
    // de coleção sem total conhecido, por fim a de outro total. Só ordena, ninguém sai.
    // Com letras ("GG30/GG70"), o número já diz a subcoleção: todas contam como iguais.
    // Jogo sem tabela de totais (Riftbound, One Piece) conta como de outro total: "025/165"
    // não põe uma carta do Riftbound antes da Iron Leaves (ACEITE-676).
    const total = Number(right.join(""));
    const rank = (d: Doc<Single>) => {
      if (same(d.number, [...left, ...right]) || !/^\d+$/.test(right.join(""))) {
        return 0;
      }
      const known = printedTotal(d.item.game, d.item.set);
      if (known === undefined) {
        return hasPrintedTotals(d.item.game) ? 1 : 2;
      }
      return known === total ? 0 : 2;
    };
    const ranked = found.map((d) => ({ item: d.item, r: rank(d) })).sort((a, b) => a.r - b.r);
    return {
      ...asTyped,
      byNumber: {
        number: words[0].raw.toUpperCase(),
        singles: ranked.map((x) => x.item),
        sameTotal: ranked.filter((x) => x.r === 0).length,
      },
    };
  }
  if (!exact) {
    const vocabulary = vocabularyOf(live);
    const fixes = words.map((w) => fix(w, all, vocabulary));
    if (fixes.some(Boolean)) {
      const fixed = words.map((w, i) => fixes[i] ?? w.raw).join(" ");
      const result = run(parse(fixed, prefixes), fixed);
      if (result.total > 0) {
        return result;
      }
    }
  }
  const card = words.find((w) => w.card);
  return { ...asTyped, parts: workingParts(words, live), missingCardNumber: card?.raw.replace(/^#/, "") };
}

/* ── Coleção sem selado (G1052) ────────────────────────────────── */

// Só One Piece: o nome do selado de Pokémon e de Riftbound não traz a sigla da coleção, e
// a linha diria "não temos" do que a loja tem.
const SEALED_WORD = /^(booster|box|caixa|display|pacote|selado)s?$/;

/** "op14", "OP-14", "op 14" e "caixa op14" viram "OP14"; "st-32" vira "ST-32". */
function onePieceCode(term: string): string | undefined {
  const words: string[] = [];
  for (const w of plain(term).split(/\s+/).filter(Boolean).map((w) => w.replace(/-/g, ""))) {
    const last = words[words.length - 1];
    if (last && /^[a-z]+$/.test(last) && /^\d+$/.test(w)) {
      words[words.length - 1] = `${last}${w}`;
    } else {
      words.push(w);
    }
  }
  const codes = words.filter((w) => !SEALED_WORD.test(w));
  if (codes.length !== 1 || words.length > 2) {
    return undefined;
  }
  const m = codes[0].match(/^([a-z]+)(\d+)$/);
  if (!m) {
    return undefined;
  }
  if (m[1] === "st" && m[2].length === 2) {
    return `ST-${m[2]}`;
  }
  const code = `${m[1]}${m[2]}`.toUpperCase();
  return setCodes("onepiece").includes(code) ? code : undefined;
}

/**
 * A busca é de uma coleção de One Piece, achou carta e nenhum selado, e o site não vende
 * nenhum selado dela agora (pré-venda conta como à venda): o código para a linha "Não
 * temos selado da OP14 agora". Senão, `undefined`.
 */
export function missingSealed(catalog: SearchCatalog, term: string, result: SearchResult): string | undefined {
  if (result.singles.length === 0 || result.sealed.length > 0) {
    return undefined;
  }
  const code = onePieceCode(term);
  if (!code) {
    return undefined;
  }
  return sellsSealed(catalog, code) ? undefined : code;
}

/** O site vende agora algum selado da coleção (pré-venda conta como à venda). */
function sellsSealed(catalog: SearchCatalog, code: string): boolean {
  // "ONE PIECE OP 18 … DOUBLE PACK" e "Deck Inicial - ST-32 - Zoro" trazem a sigla no nome.
  const own = new RegExp(`${code.replace(/-/g, "").toLowerCase()}(?!\\d)`);
  return catalog.sealed.some((s) => own.test(plain(s.name).replace(/[\s-]+/g, "")));
}

/**
 * G1053: "caixa op14" não achou nada (nem esgotado), é de uma coleção de One Piece que o
 * site conhece, e o site não vende selado dela agora. `hasCards` diz se a busca só pela
 * sigla acha carta avulsa. Senão, `undefined`, e a tela sem resultado fica a de sempre.
 */
export function missingSealedNoResults(
  catalog: SearchCatalog,
  term: string,
  result: SearchResult,
): { code: string; hasCards: boolean } | undefined {
  // Busca por número, de presente ou de preço não vira sigla: o onePieceCode já recusa.
  if (result.total > 0 || result.soldOut.length > 0) {
    return undefined;
  }
  const code = onePieceCode(term);
  // Sem carta achada para provar que a coleção existe, só vale sigla da lista ("st 99" não).
  if (!code || !setCodes("onepiece").includes(code) || sellsSealed(catalog, code)) {
    return undefined;
  }
  return { code, hasCards: searchCatalog(catalog, code).singles.length > 0 };
}

// Quem busca um presente não tem produto em mente: sem resultado, vai para o guia (G306).
// G1068: "criança", "barato" e "iniciante" também. O guia tem "Para criança" e "Para quem quer
// aprender a jogar". Kit, caixa, lata e deck sozinhos acham produto e nunca chegam aqui.
const GIFT_WORD =
  /^(presentes?|presentear|natal|natalin[oa]s?|criancas?|infantil|barat[oa]s?|iniciantes?|comecar|comecando)$/;

/** "presente", "presente até 100 reais", "kit de Natal", "pokemon barato". */
export function isGiftSearch(term: string): boolean {
  return (plain(term).match(/[a-z]+/g) ?? []).some((w) => GIFT_WORD.test(w));
}

// G1083: na busca de presente, número, idade e pessoa saem da sugestão; "kit" sozinho também. Nome de produto fica.
const GIFT_FILLER = /^(\d+|anos?|menin[oa]s?|filh[oa]s?|sobrinh[oa]s?|namorad[oa]s?|pais?|maes?)$/;
export const giftParts = (parts: string[]) => [
  ...new Set(
    parts
      .map((p) => p.split(/\s+/).filter((w) => !GIFT_FILLER.test(plain(w))).join(" "))
      .filter((p) => p && !/^kits?$/.test(plain(p))),
  ),
];

// Termo inteiro sem resultado: os maiores pedaços dele que acham algo em estoque.
function workingParts(words: Word[], live: Doc[]): string[] {
  // Número solto no meio de outras palavras acharia uma carta qualquer (G306). Só vale o que
  // é palavra do nome ou da coleção de um produto em estoque ("etb 151"), sem o que vem entre
  // parênteses: número da carta, "(100 Unidades)".
  const digits = words.map((w) => /^#?\d+$/.test(w.raw));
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
