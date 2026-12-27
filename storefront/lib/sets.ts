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
    // G996: sem o nome em inglês, "Prismatic Evolutions" achava só o selado. Nome do filtro
    // de expansões do pokemon.com/us (sv8pt5), lido em 23/12.
    PRE: "Prismatic Evolutions",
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

/** As siglas das coleções que o site conhece num jogo, como no cadastro ("OP14", "EB03"). */
export function setCodes(game: string): string[] {
  return Object.keys(SET_NAMES[game] ?? {});
}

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
    // G986 (E405): pokemon.com/br, arquivo de cartas, filtro de expansões, lido em 22/12.
    // sv09 "Amigos de Jornada"; swsh12pt5gg "Realeza Absoluta Galeria de Galar", o
    // subconjunto de swsh12pt5 "Realeza Absoluta". Fica o nome da expansão: o da galeria
    // passa de 60 no título e a carta voltaria à sigla. O número GG já diz que é a galeria.
    JTG: "Amigos de Jornada",
    CZGG: "Realeza Absoluta",
    // G992: pokemon.com/br, arquivo de cartas, filtro de expansões, lido em 23/12. A sigla
    // ligada ao código da expansão pelo rótulo em inglês do mesmo filtro no pokemon.com/us;
    // PRE pela carta Leafeon ex sv8pt5/6. LORTG (swsh11tg) fica com o nome da expansão,
    // como a CZGG: o número TG já diz que é a galeria. SFA: o filtro escreve "Fábula
    // Nebulosas"; vale "Fábulas Nebulosas", da página da expansão (tcg.pokemon.com/pt-br/
    // expansions/shrouded-fable) e do release oficial (press.pokemon.com/pt-BR), 23/12.
    // SSPR ("Cartas promocionais", genérico) e PGO (fora da fonte) ficam em inglês.
    ASR: "Estrelas Radiantes",
    BLK: "Raio Preto",
    BRS: "Astros Cintilantes",
    DRI: "Rivais Predestinados",
    FST: "Golpe Fusão",
    HIF: "Destinos Ocultos",
    LORTG: "Origem Perdida",
    MEG: "Megaevolução",
    MEW: "151",
    OBF: "Obsidiana em Chamas",
    PAF: "Destinos de Paldea",
    PAR: "Fenda Paradoxal",
    PRE: "Evoluções Prismáticas",
    SFA: "Fábulas Nebulosas",
    SIT: "Tempestade Prateada",
    SV1: "Escarlate e Violeta",
    TEF: "Forças Temporais",
    TWM: "Máscaras do Crepúsculo",
    WHT: "Fogo Branco",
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

// O total impresso da coleção (o "165" de "199/165"), G616. Só coleção em inglês com o
// total oficial (api.pokemontcg.io/v2/sets, printedTotal, conferido em 26/12/2026). Serve
// só para pôr antes, na busca pelo número, a carta da coleção pedida: nunca tira ninguém.
const PRINTED_TOTALS: Record<string, Record<string, number>> = {
  pokemon: {
    ASC: 217, ASR: 189, BLK: 86, BRS: 172, CRE: 198, CRI: 86, CRZ: 159, DAA: 189, DLR: 103,
    DRI: 182, FST: 264, GRI: 145, HIF: 68, JTG: 159, LOR: 196, MEG: 132, MEW: 165, OBF: 197,
    PAF: 91, PAL: 193, PAR: 182, PBL: 84, PFL: 94, PGO: 78, POR: 88, PRE: 131, SCR: 142,
    SFA: 64, SHF: 72, SIT: 195, SSP: 191, SUM: 149, SVI: 198, TEF: 162, TWM: 167, VIV: 185,
    WHT: 86,
  },
};

function key(code: string): string {
  return code.replace(/-/g, "").toUpperCase();
}

export function printedTotal(game: string, code: string): number | undefined {
  return PRINTED_TOTALS[game]?.[key(code)];
}

/** O jogo tem tabela de totais (hoje só Pokémon). */
export function hasPrintedTotals(game: string): boolean {
  return game in PRINTED_TOTALS;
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

/**
 * Lote 247 (G258): a coleção que só existe entre as cartas esgotadas leva à lista do jogo,
 * em vez de 404. Temporário, porque ela volta a abrir quando entrar carta. Sigla inventada
 * segue 404 (null).
 */
export function soldOutSetTarget(soldOut: Single[], game: string, slug: string): string | null {
  return findSet(soldOut, game, slug) ? `/singles/${game}` : null;
}

// G1226: endereços de coleção que as pessoas usam e que não são a sigla do cadastro. "151" é o
// nome da coleção MEW (e uma carta esgotada antiga gravada com set "151" fazia a página dar 307
// para a lista geral); "sv3pt5" é o código oficial dela no pokemon.com. Cada um leva à coleção
// certa com redirecionamento permanente.
const SET_ALIASES: Record<string, Record<string, string>> = {
  pokemon: { "151": "MEW", sv3pt5: "MEW" },
};

/** O endereço certo da coleção quando o slug é um apelido conhecido; senão null. */
export function setAliasPath(game: string, slug: string): string | null {
  const code = SET_ALIASES[game]?.[slug.toLowerCase()];
  return code ? setPath(game, code) : null;
}

export function setPath(game: string, code: string): string {
  return `/singles/${game}/colecao/${setSlug(code)}`;
}

/**
 * G1126: o link da coleção na trilha da carta. Só existe quando a página da coleção abre, pela
 * mesma conta da página (findSet nas cartas à venda). Sem carta à venda, null: a trilha vai do
 * jogo direto à carta, na tela e no BreadcrumbList.
 */
export function cardSetHref(singles: Single[], game: string, code: string): string | null {
  return findSet(singles, game, setSlug(code)) ? setPath(game, code) : null;
}
