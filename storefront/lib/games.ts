import { pixelText } from "@/lib/format";

// Game → visual mappings, generalized to every game the real catalog may carry
// (the arcade design ships 3, but stock can include Lorcana/Gundam too).

type ArtHue = "brand" | "royal" | "soft";
type Surface = "pink" | "royal" | "soft";

const ART_HUE: Record<string, ArtHue> = {
  pokemon: "brand",
  onepiece: "royal",
  riftbound: "soft",
  lorcana: "brand",
  gundam: "royal",
};

const SURFACE: Record<string, Surface> = {
  pokemon: "pink",
  onepiece: "royal",
  riftbound: "soft",
  lorcana: "pink",
  gundam: "royal",
};

const PIXEL: Record<string, string> = {
  pokemon: "POKEMON",
  onepiece: "ONE PIECE",
  riftbound: "RIFTBOUND",
  lorcana: "LORCANA",
  gundam: "GUNDAM",
};

export const GAME_NAMES: Record<string, string> = {
  pokemon: "Pokémon",
  onepiece: "One Piece",
  riftbound: "Riftbound",
  lorcana: "Disney Lorcana",
  gundam: "Gundam Card Game",
};

export const GAME_IDS = Object.keys(GAME_NAMES);

/** G650 (Designer, 23/12): a busca diz o jogo no card só quando a lista mistura 2 jogos ou mais. */
export function mixesGames(list: { kind?: string; game: string }[]): boolean {
  return new Set(list.filter((p) => p.kind === undefined || p.kind === "single").map((p) => p.game)).size >= 2;
}

export function isGameId(id: string): boolean {
  return id in GAME_NAMES;
}

/**
 * Os produtos jogo a jogo, na ordem de GAME_NAMES: Pokémon primeiro. O servidor manda
 * antes o jogo padrão do painel, One Piece; não é uma ordem de venda. Dentro de cada
 * jogo a ordem não muda, e jogo fora da lista vai para o fim.
 */
export function inGameOrder<T extends { game: string }>(list: T[]): T[] {
  const place = (id: string) => (isGameId(id) ? GAME_IDS.indexOf(id) : GAME_IDS.length);
  return [...list].sort((a, b) => place(a.game) - place(b.game));
}

// Card/box art fill color.
export function gameArtHue(game: string): ArtHue {
  return ART_HUE[game] ?? "royal";
}

// Cabinet / surface color for the Home game grid.
export function gameSurface(game: string): Surface {
  return SURFACE[game] ?? "royal";
}

// Accent-free pixel label for Press Start 2P (breadcrumbs, cabinets). Falls back
// to the accent-stripped display label for unknown games.
export function gamePixel(game: string, label: string): string {
  return PIXEL[game] ?? pixelText(label);
}

/** Só jogo com produto no site: o texto diz o que a loja tem. Sem ele, a página mostra o resto da frase. */
export const GAME_BLURB: Record<string, string> = {
  pokemon:
    "Cartas Pokémon avulsas: singles raras, full art e illustration rare, conferidas uma a uma.",
  onepiece:
    "One Piece Card Game: leaders, alternate arts, mangas e secret rares avulsas, com condição descrita carta por carta.",
  riftbound:
    "Riftbound, o TCG de League of Legends: singles de Origins e das coleções seguintes, incluindo foils e alternate arts.",
};
