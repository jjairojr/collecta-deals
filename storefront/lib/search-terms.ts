// Lote busca 21/12 (E359 a E366): como o cliente escreve o que a busca já sabe achar.
// Tudo aqui só entra quando o termo, do jeito que veio, não acha nada em estoque: o que
// hoje acerta continua igual. Nada aqui muda preço, estoque ou página de produto.

import { OPT_OUT_PARAM } from "@/lib/measure";

export function plain(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/['’`´]/g, "")
    .toLowerCase();
}

/* ── Apelidos (G864, E365) ─────────────────────────────────────── */

// Outro jeito de dizer o que o site já acha por outro nome. Só a palavra inteira.
const ALIASES: [RegExp, string][] = [
  [/\bsir\b/g, "special illustration rare"],
  [/\bsar\b/g, "special art rare"],
  [/\bbb\b/g, "booster box"],
  [/\btriple ?pack\b|\btripack\b/g, "blister triplo"],
  [/\bholografic[ao]s?\b/g, "holo"],
  [/\bdourad[ao]s?\b/g, "gold"],
  [/\brar[ao]s?\b/g, "rare"],
  // O baralho que já vem montado é o selado; sem isto viriam os deck box.
  [/\b(baralho|deck)s? (pronto|pre ?construido)s?\b/g, "baralho selado"],
  // G1058 (E448): o nome do jogo e o do personagem como o cliente escreve.
  [/\bone ?peace\b/g, "one piece"],
  [/\bruff?[iy]\b/g, "luffy"],
  [/\brift bound\b/g, "riftbound"],
];

/** O termo com os apelidos trocados, ou undefined quando nenhum apelido aparece. */
export function withAliases(term: string): string | undefined {
  const text = plain(term);
  const out = ALIASES.reduce((t, [match, words]) => t.replace(match, words), text);
  return out === text ? undefined : out;
}

/* ── Escrita pelo som (G864, E364) ─────────────────────────────── */

/**
 * O som da palavra, para "xarizard", "pikaxu", "esquirtle", "mewtu", "lufi" e "zorro":
 * ch e sh viram x, ph vira f, w vira u, y vira i, letra dobrada conta uma vez, o "e" antes
 * de "s" e consoante no começo cai e o "o" do fim vira "u". Só compara palavras inteiras.
 */
export function sound(word: string): string {
  return word
    .replace(/^es(?=[^aeiou])/, "s")
    .replace(/[cs]h/g, "x")
    .replace(/ph/g, "f")
    .replace(/w/g, "u")
    .replace(/y/g, "i")
    .replace(/o$/, "u")
    .replace(/(.)\1+/g, "$1");
}

/* ── Coleção em português (G838, E363) ─────────────────────────── */

// O nome oficial em português das coleções que o site só conhece em inglês. Só na busca:
// o título e a página do produto não mudam. Fonte: press.pokemon.com/pt-BR.
export const SET_NAMES_SEARCH: Record<string, Record<string, string>> = {
  pokemon: {
    DRI: "Rivais Predestinados",
    OBF: "Obsidiana em Chamas",
  },
};

/* ── Jogo do termo (G938, E362) ────────────────────────────────── */

const GAMES: { game: string; match: RegExp }[] = [
  { game: "pokemon", match: /\bpokemon\b/ },
  { game: "onepiece", match: /\bone ?piece\b/ },
  { game: "riftbound", match: /\briftbound\b/ },
];

/** O jogo que o termo diz ("one piece ate 50"), quando diz só um. */
export function gameOf(term: string): string | undefined {
  // G1063: com o apelido do jogo também ("one peace ate 50" é One Piece, como na busca).
  const text = withAliases(term) ?? plain(term);
  const games = GAMES.filter((g) => g.match.test(text));
  return games.length === 1 ? games[0].game : undefined;
}

/* ── Vitrine do jogo (G935, E359) ──────────────────────────────── */

// "tcg", "card game" e "jogo de cartas" dizem que é o jogo, não um produto.
const TCG = /\btcg\b|\btrading cards?(?: games?)?\b|\bcard ?games?\b|\bjogos? de cartas?\b/g;

const GAME_TOKENS = /\b(pokemon|one ?piece|riftbound)\b/g;

/** Só o nome do jogo, sem produto ("pokemon", "one piece"), com ou sem "tcg". */
export function onlyGameWords(term: string): boolean {
  const text = plain(term).replace(TCG, " ").replace(GAME_TOKENS, " ");
  return !/[a-z0-9]/.test(text);
}

/**
 * A vitrine para onde vai a busca que é só o jogo com "tcg" ("pokemon tcg", "tcg pokemon",
 * "one piece card game"): o mesmo link do rodapé. "pokemon" sozinho continua na busca. Jogo
 * que a loja não vende, ou dois jogos, ficam na busca.
 */
export function storeOf(term: string, hubs: { game: string; path: string }[]): string | undefined {
  const text = plain(term);
  if (!text.match(TCG) || !onlyGameWords(text)) {
    return undefined;
  }
  const games = GAMES.filter((g) => g.match.test(text));
  return games.length === 1 ? hubs.find((h) => h.game === games[0].game)?.path : undefined;
}

/** "tcg", "card game" ou "jogo de cartas" sem o jogo nem outra palavra: a tela "Escolha o jogo". */
export function tcgAlone(term: string): boolean {
  const text = plain(term);
  return Boolean(text.match(TCG)) && !/[a-z0-9]/.test(text.replace(TCG, " "));
}

/**
 * Design 21/12: com outra palavra ("tcg charizard", "booster tcg"), "tcg" é palavra neutra,
 * como "carta", e a busca usa só o resto. Undefined quando o termo não tem "tcg" ou só tem ele.
 */
export function withoutTcg(term: string): string | undefined {
  const text = plain(term);
  if (!text.match(TCG)) {
    return undefined;
  }
  const rest = text.replace(TCG, " ").replace(/\s+/g, " ").trim();
  return /[a-z0-9]/.test(rest) ? rest : undefined;
}

/**
 * G943: o 307 para a vitrine do jogo leva junto o ?nao-medir= da busca. Sem ele, a
 * vitrine aberta por um agente ou pela equipe ("/buscar?q=pokemon+tcg&nao-medir=1")
 * contava como visita de cliente.
 */
export function storeRedirect(store: string, optOut: string | string[] | undefined): string {
  const value = Array.isArray(optOut) ? optOut[0] : optOut;
  return value === undefined ? store : `${store}?${new URLSearchParams({ [OPT_OUT_PARAM]: value })}`;
}
