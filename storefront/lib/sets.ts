import type { Single } from "@/lib/types";

const SET_NAMES: Record<string, Record<string, string>> = {
  onepiece: {
    OP01: "Romance Dawn",
    OP02: "Paramount War",
    OP03: "Pillars of Strength",
    OP04: "Kingdoms of Intrigue",
    OP05: "Awakening of the New Era",
    OP06: "Wings of the Captain",
    OP07: "500 Years in the Future",
    OP08: "Two Legends",
    OP09: "Emperors in the New World",
    OP10: "Royal Blood",
    OP11: "A Fist of Divine Speed",
    OP12: "Legacy of the Master",
    // Lote 174 (G561): nomes da lista oficial da Bandai (en.onepiece-cardgame.com/cardlist),
    // lida pelo Explorer em 13/12. One Piece não sai em português: só o inglês.
    OP13: "Carrying On His Will",
    OP14: "The Azure Sea's Seven",
    OP15: "Adventure on Kami's Island",
    OP16: "The Time of Battle",
    OP17: "The World's Strongest Warriors",
    OP18: "The Dominance of God",
    EB01: "Memorial Collection",
    EB02: "Anime 25th Collection",
    EB03: "One Piece Heroines Edition",
    EB05: "One Piece Heroines Edition Vol.2",
    PRB2: "One Piece Card The Best Vol.2",
    P: "Promo",
  },
  pokemon: {
    SV1: "Scarlet & Violet",
    PAL: "Paldea Evolved",
    OBF: "Obsidian Flames",
    MEW: "151",
    PAR: "Paradox Rift",
    PAF: "Paldean Fates",
    TEF: "Temporal Forces",
    TWM: "Twilight Masquerade",
    SFA: "Shrouded Fable",
    SSP: "Surging Sparks",
    JTG: "Journey Together",
    DRI: "Destined Rivals",
    BLK: "Black Bolt",
    WHT: "White Flare",
    MEG: "Mega Evolution",
    PFL: "Phantasmal Flames",
    PBL: "Escuridão Absoluta",
    BRS: "Brilliant Stars",
    ASR: "Astral Radiance",
    PGO: "Pokémon GO",
    SIT: "Silver Tempest",
    CRZ: "Crown Zenith",
    CZGG: "Crown Zenith Galarian Gallery",
    LORTG: "Lost Origin Trainer Gallery",
    FST: "Fusion Strike",
    HIF: "Hidden Fates",
    // Lote 174 (G561): nome oficial em inglês do pokemon.com/us, lido pelo Explorer em 13/12.
    // Onde a sigla da loja não é a oficial, a ligação veio das cartas em estoque.
    // 30C e SV9 misturam coleções no cadastro e ficam só com a sigla.
    ASC: "Ascended Heroes",
    CRI: "Chaos Rising",
    DLR: "Delta Reign",
    POR: "Perfect Order",
    MEP: "Mega Evolution Promo Cards",
    SVP: "Scarlet & Violet Promo Cards",
    SCR: "Stellar Crown",
    LOR: "Lost Origin",
    ARTG: "Astral Radiance Trainer Gallery",
    BSTG: "Brilliant Stars Trainer Gallery",
    SITTG: "Silver Tempest: Trainer Gallery",
    SFS: "Shining Fates: Shiny Vault",
    SHF: "Shining Fates",
    DAA: "Darkness Ablaze",
    SSPR: "Sword & Shield Promo",
    GRI: "Guardians Rising",
    SUM: "Sun & Moon",
  },
  riftbound: {
    OGN: "Origins",
    SFD: "Spiritforged",
    UNL: "Unleashed",
    VEN: "Vendetta",
  },
};

export function setSlug(code: string): string {
  return code
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

// A sigla chega do cadastro com maiúscula e minúscula misturadas ("s8b" e "S8B", "sV2a"),
// e cada grafia virava uma coleção. Uma sigla (sem espaço) entra sempre em maiúsculas;
// um nome por extenso ("30th Celebration (Japanese)") fica como está. O endereço não
// muda, porque setSlug já põe tudo em minúsculas. O dado gravado também não muda.
export function setCode(raw: string): string {
  const s = raw.trim();
  return /^[A-Za-z0-9-]+$/.test(s) ? s.toUpperCase() : s;
}

// Lote 174 (G561): nome oficial em português, só com fonte. Pokémon: pokemon.com/br,
// lido pelo Explorer em 13/12 (review/lotes/lote-174.md). PBL e PFL: o nome do selado
// oficial que a loja vende (SEALED_NAMES_EN em lib/search.ts e sealed-guide.ts).
// O travessão do nome oficial ("Megaevolução — Promo") vira dois-pontos.
const SET_NAMES_PT: Record<string, Record<string, string>> = {
  pokemon: {
    PBL: "Escuridão Absoluta",
    PFL: "Fogo Fantasmagórico",
    PAL: "Evoluções em Paldea",
    SSP: "Fagulhas Impetuosas",
    ASC: "Heróis Excelsos",
    CRI: "Caos Ascendente",
    DLR: "Reinado Delta",
    POR: "Equilíbrio Perfeito",
    MEP: "Megaevolução: Promo",
    SVP: "Escarlate e Violeta: Promo",
    SCR: "Coroa Estelar",
    LOR: "Origem Perdida",
    ARTG: "Estrelas Radiantes: Galeria de Treinadores",
    BSTG: "Astros Cintilantes: Galeria de Treinadores",
    SITTG: "Tempestade Prateada: Galeria de Treinadores",
    SFS: "Destinos Brilhantes: Tesouro Brilhante",
    SHF: "Destinos Brilhantes",
    DAA: "Escuridão Incandescente",
    GRI: "Guardiões Ascendentes",
    SUM: "Sol e Lua",
  },
};

// Decks iniciais de One Piece: o nome oficial é o do personagem. Entra só no título e
// na descrição, nunca na busca (E184): senão "luffy" ou "zoro" trariam o deck inteiro.
const DECK_NAMES: Record<string, Record<string, string>> = {
  onepiece: {
    ST01: "Straw Hat Crew",
    ST12: "Zoro and Sanji",
    ST15: "Red Edward.Newgate",
    ST16: "Green Uta",
    ST21: "Gear5",
    ST26: "Purple/Black Monkey.D.Luffy",
    ST30: "Luffy & Ace",
  },
};

// G923: coleções japonesas de Pokémon. Entram só as siglas em que o TCGplayer e a
// Bulbapedia dão o mesmo nome, lidas em 21/12 (review/lotes/g923-siglas.md). As outras
// (SV9, SV10, S8A-G…) ficam só com a sigla. Vale só para o título e a descrição da carta
// japonesa: a página da coleção, a busca e o endereço não mudam.
// `title` é o nome curto do título (promos); `pack` marca coleção vendida em pacote.
export interface JapaneseSet {
  name: string;
  title?: string;
  pack?: boolean;
}

const SET_NAMES_JP: Record<string, Record<string, JapaneseSet>> = {
  pokemon: {
    S12A: { name: "VSTAR Universe" },
    M2A: { name: "MEGA Dream ex" },
    SV1V: { name: "Violet ex" },
    SV2D: { name: "Clay Burst" },
    SV4K: { name: "Ancient Roar" },
    SV6: { name: "Transformation Mask" },
    SV7: { name: "Stellar Miracle" },
    M2: { name: "Inferno X" },
    M5: { name: "Abyss Eye" },
    SV3: { name: "Ruler of the Black Flame" },
    SV5A: { name: "Crimson Haze" },
    M1S: { name: "Mega Symphonia" },
    M4: { name: "Ninja Spinner" },
    SV7A: { name: "Paradise Dragona" },
    SV1S: { name: "Scarlet ex" },
    SV5M: { name: "Cyber Judge" },
    SV8: { name: "Super Electric Breaker" },
    M1L: { name: "Mega Brave" },
    M3: { name: "Nihil Zero" },
    SV1A: { name: "Triplet Beat" },
    SV4M: { name: "Future Flash" },
    SV5K: { name: "Wild Force" },
    SV2A: { name: "Pokémon Card 151" },
    S10B: { name: "Pokémon GO" },
    S8A: { name: "25th Anniversary Collection" },
    SV2P: { name: "Snow Hazard" },
    SV3A: { name: "Raging Surf" },
    S11A: { name: "Incandescent Arcana" },
    S8B: { name: "VMAX Climax" },
    SV11B: { name: "Black Bolt" },
    SV6A: { name: "Night Wanderer" },
    SM11B: { name: "Dream League" },
    SV8A: { name: "Terastal Fest ex" },
    // Promos (Designer, 21/12): nome curto no título, oficial na descrição.
    MP: { name: "M-P Promotional Cards", title: "Promo M-P", pack: true },
    SP: { name: "Sword & Shield Promos", title: "Promo S-P" },
    S8AP: { name: "Promo Card Pack 25th Anniversary Edition", title: "Promo 25th Anniversary" },
  },
};

function key(code: string): string {
  return code.replace(/-/g, "").toUpperCase();
}

/** O nome da coleção japonesa (G923), ou nada quando a sigla não tem nome confirmado. */
export function japaneseSet(game: string, code: string): JapaneseSet | undefined {
  return code ? SET_NAMES_JP[game]?.[key(code)] : undefined;
}

function nameEN(game: string, code: string): string | undefined {
  return SET_NAMES[game]?.[key(code)];
}

function namePT(game: string, code: string): string | undefined {
  return SET_NAMES_PT[game]?.[key(code)];
}

// Os nomes que a busca conhece para a coleção: o oficial em inglês e o em português.
// Nome de deck fica de fora (E184).
export function setName(game: string, code: string): string | undefined {
  const names = [...new Set([nameEN(game, code), namePT(game, code)].filter(Boolean))];
  return names.length > 0 ? names.join(" ") : undefined;
}

// O nome da coleção no título e na descrição (G561): o oficial em português, senão o
// oficial em inglês (ou o do deck), senão nenhum, e fica só a sigla.
export function setTitleName(game: string, code: string): { name?: string; pt: boolean } {
  const pt = namePT(game, code);
  if (pt) {
    return { name: pt, pt: true };
  }
  return { name: nameEN(game, code) ?? DECK_NAMES[game]?.[key(code)], pt: false };
}

export function baseCardName(name: string): string {
  return name.replace(/\s*\([^)]*\)/g, "").trim();
}

export function setLabel(game: string, code: string): string {
  const name = nameEN(game, code);
  return name ? `${code} ${name}` : code;
}

export interface SetSummary {
  code: string;
  slug: string;
  label: string;
  count: number;
  minPrice: number;
}

export function setsOf(singles: Single[], game: string): SetSummary[] {
  const bySet = new Map<string, Single[]>();
  for (const s of singles) {
    if (s.game !== game || !s.set) {
      continue;
    }
    const list = bySet.get(s.set) ?? [];
    list.push(s);
    bySet.set(s.set, list);
  }
  return [...bySet.entries()]
    .map(([code, list]) => ({
      code,
      slug: setSlug(code),
      label: setLabel(game, code),
      count: list.length,
      minPrice: Math.min(...list.map((s) => s.price)),
    }))
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
}

export function findSet(singles: Single[], game: string, slug: string): SetSummary | null {
  return setsOf(singles, game).find((s) => s.slug === slug) ?? null;
}

export function setPath(game: string, code: string): string {
  return `/singles/${game}/colecao/${setSlug(code)}`;
}
