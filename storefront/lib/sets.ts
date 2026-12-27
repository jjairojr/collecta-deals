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

function key(code: string): string {
  return code.replace(/-/g, "").toUpperCase();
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

// G1353 (Explorer, review/explorer.md "G1353 nomes das coleções", lido em 27/12 só em fonte
// oficial): o nome das coleções que não têm nome oficial em inglês. Pokémon japonês: o nome do
// produto em pokemon-card.com (o caminho de cada um vai ao lado); a ligação de cada sigla de par
// (SV1S/SV1V, SV2P/SV2D, SV4K/SV4M, SV5K/SV5M, M1L/M1S) veio de uma carta do buscador oficial.
// Só o llms-full usa: a busca (setName), o filtro e a trilha (setLabel) e o título não mudam.
// Sem fonte, fica só a sigla: S-P, SWSHP, SV0D, SWSD (Pokémon) e ROPP (Riftbound). DON não é
// coleção (LLMS_NOT_A_SET). CLF, CLK e CLL são os 3 decks do Classic: a fonte não diz qual deck
// é cada sigla, então vai o nome do produto.
const LLMS_SET_NAMES: Record<string, Record<string, string>> = {
  pokemon: {
    M2A: "ハイクラスパック「MEGAドリームex」", // /ex/m2a/
    S12A: "ハイクラスパック「VSTARユニバース」", // /ex/s12a/
    "M-P": "ポケモンカードゲーム MEGA プロモカード", // /card-search/index.php
    SV7: "拡張パック「ステラミラクル」", // /ex/sv7/
    SV9: "拡張パック「バトルパートナーズ」", // /ex/sv9/ (as cartas SV9 da loja são japonesas)
    M2: "拡張パック「インフェルノX」", // /ex/m2/
    M5: "MEGA 拡張パック「アビスアイ」", // /ex/m5/
    SV1V: "拡張パック「バイオレットex」", // /ex/sv1/ + carta 42625
    SV3: "拡張パック「黒炎の支配者」", // /ex/sv3/
    SV5A: "強化拡張パック「クリムゾンヘイズ」", // /products/sv/sv5a.html
    SV6: "拡張パック「変幻の仮面」", // /ex/sv6/
    M1S: "拡張パック「メガシンフォニア」", // /ex/m1/ + carta 47797
    M4: "MEGA 拡張パック「ニンジャスピナー」", // /ex/m4/
    SV4K: "拡張パック「古代の咆哮」", // /ex/sv4/ + carta 44247
    SV7A: "強化拡張パック「楽園ドラゴーナ」", // /products/sv/sv7a.html
    SV1S: "拡張パック「スカーレットex」", // /ex/sv1/ + carta 42547
    SV2D: "拡張パック「クレイバースト」", // /products/sv/sv2.html + carta 43137
    M1L: "拡張パック「メガブレイブ」", // /ex/m1/ + carta 47734
    M3: "拡張パック「ムニキスゼロ」", // /ex/m3/
    SV1A: "強化拡張パック「トリプレットビート」", // /products/sv/sv1a.html
    SV5M: "拡張パック「サイバージャッジ」", // /ex/sv5/ + carta 45218
    SV8: "拡張パック「超電ブレイカー」", // /ex/sv8/
    SV2A: "強化拡張パック「ポケモンカード151」", // /ex/sv2a/
    SV4M: "拡張パック「未来の一閃」", // /ex/sv4/ + carta 44313
    SV5K: "拡張パック「ワイルドフォース」", // /ex/sv5/ + carta 45147
    SV9A: "強化拡張パック「熱風のアリーナ」", // /products/sv/sv9a.html
    S8A: "拡張パック「25th ANNIVERSARY COLLECTION」", // /ex/25th/products/ + carta 40066
    SV2P: "拡張パック「スノーハザード」", // /products/sv/sv2.html + carta 44956
    MBG: "スターターセットMEGA メガゲンガーex", // /info/005175.html + carta 48262
    S10B: "強化拡張パック「Pokémon GO」", // /ex/s10b/
    S11A: "強化拡張パック「白熱のアルカナ」", // /products/s/s11a.html
    "S8A-G": "25th ANNIVERSARY GOLDEN BOX", // /ex/25th/products/ + carta 41664
    SV10: "拡張パック「ロケット団の栄光」", // /ex/sv10/
    SV11B: "拡張パック「ブラックボルト」", // /ex/sv11/ + carta 47537
    SV3A: "強化拡張パック「レイジングサーフ」", // /products/sv/sv3a.html
    SV6A: "強化拡張パック「ナイトワンダラー」", // /products/sv/sv6a.html
    CLF: "ポケモンカードゲーム Classic", // /ex/classic/ + carta 44413
    CLK: "ポケモンカードゲーム Classic", // /ex/classic/ + carta 44415
    CLL: "ポケモンカードゲーム Classic", // /ex/classic/ + carta 44414
    "S8A-P": "プロモカードパック「25th ANNIVERSARY edition」", // /ex/25th/products/ + carta 50777
    S8B: "ハイクラスパック「VMAXクライマックス」", // /ex/s8b/
    SM11B: "強化拡張パック「ドリームリーグ」", // /ex/sm11b/
    SV8A: "ハイクラスパック「テラスタルフェスex」", // /ex/sv8a/
    SVG: "スペシャルデッキセットex フシギバナ・リザードン・カメックス", // /products/sv/svg.html
  },
  onepiece: {
    "OP-PR": "Promotion card", // en.onepiece-cardgame.com/cardlist/ (série 569901)
  },
  riftbound: {
    RAD: "Radiance", // riftbound.leagueoflegends.com/en-us/card-gallery/
  },
};

// G1353: siglas do cadastro que não são coleção e ficam fora da lista do llms-full. DON é o
// tipo de carta "DON!! Card" do One Piece, que sai em vários produtos.
const LLMS_NOT_A_SET: Record<string, string[]> = {
  onepiece: ["DON"],
};

function llmsName(game: string, code: string): string | undefined {
  return Object.entries(LLMS_SET_NAMES[game] ?? {}).find(([c]) => key(c) === key(code))?.[1];
}

// G1353: o rótulo da coleção no llms-full. Igual ao setLabel, e onde não há nome oficial em
// inglês entra o nome do deck (DECK_NAMES), o mesmo do título da página, ou o nome oficial do
// produto (LLMS_SET_NAMES). Só o llms usa: o filtro e a trilha seguem com o setLabel. Sem nome
// em nenhuma fonte, fica só a sigla.
export function setLlmsLabel(game: string, code: string): string {
  const name = nameEN(game, code) ?? DECK_NAMES[game]?.[key(code)] ?? llmsName(game, code);
  return name ? `${code} ${name}` : code;
}

/** G1353: se a sigla entra na lista de coleções do llms-full (DON, por exemplo, não entra). */
export function llmsListsSet(game: string, code: string): boolean {
  return !(LLMS_NOT_A_SET[game] ?? []).some((c) => key(c) === key(code));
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
