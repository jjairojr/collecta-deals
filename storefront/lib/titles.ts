import { SEM_JUROS } from "@/lib/payment";
import { cardVersion, cleanCard, glued, plain, titleGrade, type CardFields } from "@/lib/card-name";
import { contentsOf, packOrBox } from "@/lib/sealed-guide";
import { renamedSealedTitle } from "@/lib/sealed-names";
import { setTitleName } from "@/lib/sets";
import type { Sealed } from "@/lib/types";

// Lote 174 (G561, G562): título e descrição das páginas de coleção e de carta, com o
// nome da coleção e sem preço. Modelos do Designer em review/design.md, seção "Lote 174".

/** O Google mostra uns 60 caracteres do título. */
export const TITLE_MAX = 60;
/** G1042: com a versão, o título da carta vai até 72. */
const TITLE_CAP = 72;
/** Jogos em que o código da carta (OP06-115, ST12-003) já diz o jogo. */
const CODE_SAYS_GAME = new Set(["onepiece"]);
const BRAND = " | Collecta";
/** G1223 V18-2: o layout põe " | Collecta" no fim de todo título que não é `absolute`. */
const TEMPLATE_SUFFIX = BRAND;
/**
 * G1335: o title da página para o `metadata`. Quando ele já termina em "Collecta" (ou
 * "Collecta TCG"), vai `absolute`, sem o " | Collecta" do layout: "Sobre a Collecta", e não
 * "Sobre a Collecta | Collecta". Os outros seguem com o " | Collecta".
 */
export function layoutTitle(title: string): string | { absolute: string } {
  return /\bCollecta(\s+TCG)?$/i.test(title.trim()) ? { absolute: title } : title;
}
/** G1111: o Google mostra uns 155 caracteres da descrição. */
export const DESCRIPTION_MAX = 155;
/** O primeiro texto que cabe em `max`; se nenhum cabe, o último (o mais curto). */
export function firstFit(options: string[], max: number): string {
  return options.find((t) => t.length <= max) ?? options[options.length - 1];
}

/* ── Coleção ───────────────────────────────────────────────────── */

function collectionWithName(game: string, code: string): { name?: string; pt: boolean } {
  return setTitleName(game, code);
}

/** G1223 V18-1: o nome sem o subtítulo ("Estrelas Radiantes: Galeria de Treinadores" → "Estrelas Radiantes"). */
function collectionShort(name: string): string {
  return name.split(":")[0].trim();
}

function collectionWhat(code: string, name: string | undefined, pt: boolean): string {
  return !name ? code : pt ? `${name} (${code})` : `${code} ${name}`;
}

/**
 * "Cartas avulsas Escuridão Absoluta (PBL) de Pokémon", "Cartas avulsas OP09 Emperors in
 * the New World de One Piece" ou "Cartas avulsas OP18 de One Piece", sempre com o
 * " | Collecta" do layout (G1223 V18-1, a mesma regra da G1221). Acima de 60, sai primeiro
 * o "de {jogo}", depois o subtítulo da coleção (": Galeria de Treinadores") e por último
 * "avulsas". O código da coleção nunca sai. Se o nome da coleção já tem o jogo, o jogo não
 * repete.
 */
export function collectionTitle(game: string, code: string, gameName: string): string {
  const { name, pt } = collectionWithName(game, code);
  const what = collectionWhat(code, name, pt);
  const short = collectionWhat(code, name && collectionShort(name), pt);
  // "One Piece Heroines Edition" já diz o jogo: como no título da carta, ele não repete.
  const hasGame = !!name && plain(name).includes(plain(gameName));
  const options = [
    ...(hasGame ? [] : [`Cartas avulsas ${what} de ${gameName}`]),
    `Cartas avulsas ${what}`,
    `Cartas avulsas ${short}`,
    `Cartas ${short}`,
  ];
  return firstFit(options, TITLE_MAX - TEMPLATE_SUFFIX.length);
}

/** "Escuridão Absoluta (PBL)", ou só a sigla quando não há nome oficial. */
export function collectionNamed(game: string, code: string): string {
  const { name } = collectionWithName(game, code);
  return name ? `${name} (${code})` : code;
}

/**
 * Sem preço (G550): o trecho do Google fica velho quando o preço muda. G1223 V18-4: até 155,
 * com o "em até 6x sem juros" sempre. Acima de 155, sai ", conferidas uma a uma"; se ainda
 * passar, o subtítulo da coleção; depois o jogo, se o nome já diz o jogo ("One Piece Heroines
 * Edition"), e por último o "na Collecta". O código da coleção nunca sai.
 */
export function collectionDescription(game: string, code: string, gameName: string, count: number): string {
  const cards = count === 1 ? "1 carta avulsa" : `${count} cartas avulsas`;
  const { name } = collectionWithName(game, code);
  const named = collectionNamed(game, code);
  const short = name ? `${collectionShort(name)} (${code})` : code;
  const buy = `Pix ou cartão em até 6x${SEM_JUROS} e envio para todo o Brasil.`;
  return firstFit(
    [
      `${cards} da coleção ${named} de ${gameName} na Collecta, conferidas uma a uma. ${buy}`,
      `${cards} da coleção ${named} de ${gameName} na Collecta. ${buy}`,
      `${cards} da coleção ${short} de ${gameName} na Collecta. ${buy}`,
      // Com estoque de 2 dígitos, a EB05 passa de 155: o jogo sai quando o nome já diz o jogo, depois o "na Collecta".
      ...(name && plain(name).includes(plain(gameName)) ? [`${cards} da coleção ${short} na Collecta. ${buy}`] : []),
      `${cards} da coleção ${short} de ${gameName}. ${buy}`,
    ],
    DESCRIPTION_MAX,
  );
}

/** G1223 V18-3: a série que vem antes do nome da coleção de selado ("Megaevolução — Reinado Delta"). */
const SEALED_SERIES = /^(megaevolu[cç][aã]o|escarlate e violeta|espada e escudo|sol e lua)\s+—\s+/i;

/**
 * G1223 V18-3: "{coleção}: selados, preços e o que vem", com o " | Collecta" do layout. Acima
 * de 60, sai primeiro a série ("Megaevolução — "), depois ", preços" e depois "e o que vem".
 * O nome da coleção fica sempre.
 */
export function sealedCollectionTitle(name: string): string {
  const short = name.replace(SEALED_SERIES, "");
  return firstFit(
    [`${name}: selados, preços e o que vem`, `${short}: selados, preços e o que vem`, `${short}: selados e o que vem`, `${short}: selados`],
    TITLE_MAX - TEMPLATE_SUFFIX.length,
  );
}

/* ── Carta ─────────────────────────────────────────────────────── */

// G1110: a limpeza do nome mora em lib/card-name, que os cards do cliente também usam.
export { cardName, cardProductName, cleanCard, type CleanCard } from "@/lib/card-name";

// G1018 R1: a nota da slab mora em lib/grade, que o h1 da página (cliente) também usa.
export { gradeTag } from "@/lib/grade";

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

type SealedFields = Pick<Sealed, "game" | "gameLabel" | "name" | "headline" | "language"> & Partial<Pick<Sealed, "slug">>;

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
  // G1222: "(CHN) Booster - Gem Pack Vol.2" também já diz que é 1 pacote.
  return n === 1 && /^(\(\w+\)\s*)?booster\s+(?!(box|bundle)\b)\S/i.test(name.trim());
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

const ETB_EN = "Elite Trainer Box";
// G1247: o "(ETB)" do nome e o "Elite Trainer Box" que o headline põe na frente.
const ETB_TAG = /\(\s*etb\s*\)/gi;
const ETB_EN_FIRST = /^\s*elite trainer box\b\s*/i;

/**
 * G1018 R4, com a G1221 e a G1247: "ETB {coleção} ({n} pacotes) – Elite Trainer Box | Collecta",
 * para o nome "Coleção Treinador Avançado - {série} - {coleção}[ - Pokémon Center]". A coleção
 * é o último trecho, sem a série; "Pokémon Center" vem logo depois dela, porque é outro produto.
 * - G1247 (regra do Lead, 21881): "Elite Trainer Box" no title, que é como o Google acha a
 *   caixa. "Coleção Treinador Avançado" fica na description e no H1. O "(ETB)" do nome e o
 *   "Elite Trainer Box" do começo saem antes de partir: o "ETB" já vem na frente.
 * - G1221: a marca fica sempre. "ETB", a coleção e os pacotes ficam sempre. Acima de 60, sai
 *   "– Elite Trainer Box" (o "ETB" já diz).
 * - Nome "Elite Trainer Box {coleção}", sem "Coleção Treinador Avançado":
 *   "ETB {coleção} ({n} pacotes) – Elite Trainer Box · {jogo} | Collecta". Acima de 60, sai o
 *   jogo, depois "– Elite Trainer Box".
 * - O que não é ETB continua igual.
 */
function etbTitle(item: SealedFields, packs: string): string | undefined {
  const full = item.headline ?? item.name;
  const englishFirst = ETB_EN_FIRST.test(full);
  const name = full.replace(ETB_TAG, " ").replace(ETB_EN_FIRST, "");
  if (/\betb\b|elite trainer box/i.test(name)) {
    return undefined;
  }
  const parts = name
    .replace(/\((ING|PT-BR|JP|JAP)\)/gi, " ")
    .split(/\s+-\s+/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  if (!parts.some((p) => ETB_PART.test(p))) {
    if (!englishFirst || parts.length !== 1) {
      return undefined;
    }
    const head = `ETB ${[parts[0], packs].filter(Boolean).join(" ")}`;
    return firstFit([`${head} – ${ETB_EN} · ${item.gameLabel}${BRAND}`, `${head} – ${ETB_EN}${BRAND}`, `${head}${BRAND}`], TITLE_MAX);
  }
  const rest = parts.filter((p) => !ETB_PART.test(p) && !POKEMON_CENTER.test(p));
  if (rest.length === 0) {
    return undefined;
  }
  const collection = [rest[rest.length - 1], parts.find((p) => POKEMON_CENTER.test(p))].filter(Boolean).join(" ");
  const head = `ETB ${[collection, packs].filter(Boolean).join(" ")}`;
  return firstFit([`${head} – ${ETB_EN}${BRAND}`, `${head}${BRAND}`], TITLE_MAX);
}

// G1221 passo 3: a série antes do nome da coleção ("Megaevolução 6 - Reinado Delta" →
// "Reinado Delta"). Só a série com número; a coleção fica.
const SERIES = /\b(megaevolu[cç][aã]o|escarlate e violeta|espada e escudo|sol e lua)\s+\d+(\.\d+)?\s*-\s*/gi;

// G1221 passo 4: palavras que o nome repete ou que só alongam, uma troca por vez.
const SHORTER: [RegExp, string][] = [
  [/\bbaralho pr[eé][- ]constru[ií]do\s*-\s*baralho\s+/i, "Baralho "],
  [/\bkit colecion[aá]vel\s*-\s*/i, "Kit "],
  // G1340: "Coleção de Torneios" é o nome oficial; sai o "Box", e não o "Coleção".
  [/\bbox (cole[cç][aã]o de torneios)\b/i, "$1"],
  [/\bbox cole[cç][aã]o\s+/i, "Box "],
  [/\bcole[cç][aã]o com\s+/i, "com "],
  [/\bcelebra[cç][aã]o de 30 anos\b/i, "Celebração 30 Anos"],
];

/**
 * G1018 R2 e R3, com a G1221: "{Nome} {(N pacotes)} · {Jogo} | Collecta", sem preço. O jogo não
 * entra quando o nome já tem. A marca fica sempre. Acima de 60, corta nesta ordem e para no
 * primeiro passo que cabe: o jogo, o subtítulo da coleção, a série, as palavras repetidas (uma
 * por vez) e os traços entre as partes. Se ainda passar de 60, fica assim, com a marca. Nome,
 * código, coleção, pacotes e idioma nunca saem. (Antes a marca saía primeiro: G1028 A2.)
 */
export function sealedProductTitle(item: SealedFields): { absolute: string } {
  // G1300 e G1317: o title fixo do produto renomeado (lib/sealed-names.ts), com o texto do diff ao CEO.
  const fixed = renamedSealedTitle(item.slug, item.name);
  if (fixed) {
    return { absolute: fixed };
  }
  // G1198: o pacote avulso do OP18 diz "(1 pacote)". O jogo fica no nome, como na caixa.
  const pack = packOrBox(item) === "pack";
  const packs = pack ? "(1 pacote)" : sealedPacks(item);
  const etb = etbTitle(item, packs);
  if (etb) {
    return { absolute: etb };
  }
  // G1041: Coleção Treinador Avançado fora do molde do etbTitle também diz "ETB".
  const full = etbName(item.headline ?? item.name);
  const hasGame = plain(full).includes(plain(item.gameLabel));
  const build = (name: string, withGame: boolean) =>
    `${[name, packs].filter(Boolean).join(" ")}${withGame && !hasGame ? ` · ${item.gameLabel}` : ""}${BRAND}`;
  const steps: string[] = [build(full, true)];
  let name = full;
  const next = (to: string) => {
    if (to !== name) {
      name = to.replace(/\s+/g, " ").trim();
      steps.push(build(name, false));
    }
  };
  steps.push(build(name, false));
  next(withoutSubtitle(name, item.game));
  next(name.replace(SERIES, ""));
  for (const [from, to] of SHORTER) {
    next(name.replace(from, to));
  }
  next(name.replace(/\s+[-–]\s+/g, " "));
  return { absolute: steps.find((t) => t.length <= TITLE_MAX) ?? steps[steps.length - 1] };
}

/**
 * G1301: o nome curto da G1221 para o feed e o llms, o mesmo do title, sem " | Collecta" e sem
 * o " · {jogo}" do fim (o feed já diz o jogo depois).
 */
export function sealedShortName(item: SealedFields): string {
  const title = sealedProductTitle(item).absolute;
  const name = title.endsWith(BRAND) ? title.slice(0, -BRAND.length) : title;
  const game = ` · ${item.gameLabel}`;
  return name.endsWith(game) ? name.slice(0, -game.length) : name;
}
