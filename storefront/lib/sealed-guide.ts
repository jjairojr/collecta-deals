import type { Sealed } from "@/lib/types";

export interface BoxContents {
  match: RegExp;
  /** Só para o produto neste idioma: a quantidade muda de um idioma para outro. */
  language?: string;
  /** A loja cadastrou sem a etiqueta de idioma: vale também quando o produto não diz qual é. */
  untagged?: boolean;
  text: string;
}

export interface SealedCollection {
  game: string;
  slug: string;
  name: string;
  short: string;
  nameEN?: string;
  released?: string;
  match: RegExp;
  /** Only items in this language (s.language, from the Liga tag) belong here. */
  language?: string;
  /**
   * Only the "Sobre" box on the product page: no collection page, so it stays out
   * of the links, the sitemap and llms.txt, and its address does not open.
   */
  aboutOnly?: boolean;
  /**
   * G890: o set oficial da coleção, com o código da fonte citada na entrada. Só a coleção
   * japonesa de 30 anos tem: o cadastro grava o selado sem set e o sets.go não chega à vitrine.
   */
  set?: { name: string; code: string };
  /**
   * Mesmo tema com outro nome no cadastro: a página mostra num bloco à parte o que
   * casa aqui e não é da coleção. `first` vem antes; o resto, por preço.
   */
  also?: { title: string; listId: string; match: RegExp; first: RegExp };
  summary: string;
  contents: BoxContents[];
}

// 30 anos. Cada linha foi conferida na página do fabricante ou na embalagem em
// 11/12/2026 e vale só para aquele produto e idioma. A ETB Pokémon Center fica sem
// texto até a loja olhar a caixa.
const POKEMON_30_YEARS: BoxContents[] = [
  // O cadastro chama de mini lata e a foto é do expositor com 10; o preço é de 1.
  {
    match: /mini lata/i,
    language: "Português",
    text: "1 mini lata lacrada. A foto mostra o expositor; o preço é de 1 lata.",
  },
  // Nas coleções principais o combo tem outra quantidade.
  {
    match: /combo de pacotes/i,
    language: "Português",
    text: "6 pacotes de booster com 6 cartas cada, 36 no total. Só os pacotes, sem acessórios.",
  },
  {
    match: /cole[cç][aã]o com p[oô]ster/i,
    language: "Português",
    text: "3 pacotes de booster com 6 cartas cada, 3 cartas promocionais (Articuno, Zapdos e Moltres) e 1 pôster impresso dos dois lados.",
  },
  {
    match: /blister triplo.*adesivos.*exeggutor de alola/i,
    language: "Português",
    text: "3 pacotes de booster com 6 cartas cada, 1 carta promocional foil do Exeggutor de Alola e 1 folha de adesivos.",
  },
  {
    match: /blister triplo.*adesivos.*lucario/i,
    language: "Português",
    text: "3 pacotes de booster com 6 cartas cada, 1 carta promocional foil do Lucario e 1 folha de adesivos.",
  },
  {
    match: /baralho batalha.*espeon ex/i,
    language: "Português",
    text: "Baralho pronto de 60 cartas, 1 carta promocional do Victini, caixa de baralho, contadores de dano e moeda. Não traz pacotes de booster.",
  },
  {
    match: /baralho batalha.*umbreon ex/i,
    language: "Português",
    text: "Baralho pronto de 60 cartas, 1 carta promocional do Zeraora, caixa de baralho, contadores de dano e moeda. Não traz pacotes de booster.",
  },
  {
    match: /^(?!.*pok[eé]mon center).*(\betb\b|treinador avan[cç]ado|elite trainer)/i,
    language: "Inglês",
    text: "9 pacotes de booster, 1 carta promocional da Nidorina, 16 energias foil, 65 sleeves, guia da coleção, dados, moeda e caixa com 6 divisórias.",
  },
];

const POKEMON_MAIN_SET: BoxContents[] = [
  { match: /caixa de booster|booster box/i, text: "36 pacotes de booster da coleção na caixa display lacrada." },
  {
    match: /\betb\b|treinador avan[cç]ado|elite trainer/i,
    text: "9 pacotes de booster, 1 carta promocional, sleeves, cartas de energia, dados e marcadores, numa caixa que serve de organizador.",
  },
  { match: /combo de pacotes/i, text: "18 pacotes de booster da coleção numa só embalagem, sem acessórios." },
  { match: /blister triplo/i, text: "3 pacotes de booster e 1 carta promocional." },
  { match: /blister qu[aá]druplo/i, text: "4 pacotes de booster e 1 carta promocional." },
];

export const SEALED_COLLECTIONS: SealedCollection[] = [
  {
    game: "pokemon",
    slug: "reinado-delta",
    name: "Megaevolução — Reinado Delta",
    short: "Reinado Delta",
    nameEN: "Mega Evolution—Delta Reign",
    released: "2026-11-06",
    match: /reinado delta/i,
    summary:
      "Sexta expansão da série Megaevolução de Pokémon Estampas Ilustradas, com lançamento mundial em 6 de novembro de 2026. A carta de destaque é Mega Rayquaza ex, de volta ao jogo pela primeira vez desde a era XY, e a coleção estreia os Estádios Lendários, formados pela combinação de duas cartas de Estádio.",
    contents: [
      { match: /blister unit[aá]rio/i, language: "Português", text: "1 pacote de booster com 6 cartas, sem carta promocional." },
      ...POKEMON_MAIN_SET,
    ],
  },
  {
    game: "pokemon",
    slug: "escuridao-absoluta",
    name: "Megaevolução — Escuridão Absoluta",
    short: "Escuridão Absoluta",
    nameEN: "Mega Evolution—Pitch Black",
    released: "2026-07-17",
    match: /escurid[aã]o absoluta/i,
    summary:
      "Quinta expansão da série Megaevolução de Pokémon Estampas Ilustradas, lançada mundialmente em 17 de julho de 2026, com Darkrai como Pokémon de destaque.",
    contents: POKEMON_MAIN_SET,
  },
  {
    game: "pokemon",
    slug: "caos-ascendente",
    name: "Megaevolução — Caos Ascendente",
    short: "Caos Ascendente",
    nameEN: "Mega Evolution—Chaos Rising",
    released: "2026-05-22",
    match: /caos ascendente/i,
    summary:
      "Quarta expansão da série Megaevolução de Pokémon Estampas Ilustradas, lançada em 22 de maio de 2026, com Mega Greninja ex na capa e Mega Floette ex entre os destaques.",
    contents: POKEMON_MAIN_SET,
  },
  {
    game: "pokemon",
    slug: "gem-pack",
    name: "GEM Pack (chinês simplificado)",
    short: "GEM Pack",
    match: /gem pack/i,
    summary:
      "Linha de boosters do mercado chinês, impressa em chinês simplificado, com pacotes pequenos de 4 cartas, todas foil. Cada volume (Vol. 2, 3, 6, 7…) é uma caixa diferente, com sua própria seleção de artes.",
    contents: [
      // Packs per box by volume, as the retailers list them (Target, Newegg), checked 06/12/2026.
      {
        match: /gem pack vol\.?\s*0?2\b/i,
        text: "Caixa lacrada com 15 pacotes de 4 cartas, todas foil (60 cartas), em chinês simplificado.",
      },
      {
        match: /gem pack vol\.?\s*0?3\b/i,
        text: "Caixa lacrada com 18 pacotes de 4 cartas, todas foil (72 cartas), em chinês simplificado.",
      },
      // 18: nas regras de venda da Pokémon China, 36 pacotes são 2 caixas (11/12/2026).
      {
        match: /gem pack vol\.?\s*0?4\b/i,
        text: "Caixa lacrada com 18 pacotes de 4 cartas, todas foil (72 cartas), em chinês simplificado.",
      },
      { match: /gem pack/i, text: "Caixa lacrada com pacotes de 4 cartas, todas foil, em chinês simplificado." },
    ],
  },
  {
    game: "pokemon",
    slug: "pokemon-center-japao",
    name: "Box Coleção Pokémon Center (Japão)",
    short: "Pokémon Center Japão",
    match: /pok[eé]mon center/i,
    language: "Japonês",
    summary:
      "Boxes de coleção das lojas Pokémon Center do Japão, cada uma dedicada a uma unidade (Fukuoka, Hiroshima, Tohoku), com produto em japonês. Saem pouco do Japão, por isso chegam ao Brasil em quantidade pequena.",
    // "Box Coleção" parece trazer booster, e estas não trazem. Conferido nas páginas
    // oficiais do Pokémon Center em 11/12/2026: 4521329427669 e 4521329431277.
    contents: [
      {
        match: /hiroshima/i,
        text: "Não traz pacotes de booster. Vem com 1 carta promocional foil do Pikachu de Hiroshima, 1 caixa para cartas, 64 sleeves e 1 deck case, em japonês.",
      },
      {
        match: /tohoku/i,
        text: "Não traz pacotes de booster. Vem com 1 carta promocional foil do Pikachu de Tohoku, 1 caixa para cartas, 64 sleeves e 1 deck case, em japonês.",
      },
    ],
  },
  {
    game: "pokemon",
    slug: "pokemon-center-ingles",
    name: "Pokémon Center (inglês)",
    short: "Pokémon Center",
    match: /pok[eé]mon center/i,
    language: "Inglês",
    aboutOnly: true,
    summary: "Versões das lojas Pokémon Center, em inglês.",
    contents: [],
  },
  {
    game: "pokemon",
    slug: "30-anos-china",
    name: "Card Display 30th Celebration (chinês)",
    short: "30 anos (China)",
    match: /30th celebration/i,
    summary:
      "Kits colecionáveis em chinês da celebração de 30 anos de Pokémon, cada um com um Pokémon de destaque, como Sylveon e Greninja.",
    contents: [
      {
        match: /greninja/i,
        text: "3 pacotes de cartas da coleção de 30 anos, com 6 cartas sortidas em cada; 1 carta foil Greninja ex; 1 porta-carta temático em forma de chaveiro. Cartas em chinês.",
      },
      {
        match: /sylveon/i,
        text: "3 pacotes de cartas da coleção de 30 anos, com 6 cartas sortidas em cada; 1 carta foil Sylveon ex; 1 porta-carta temático em forma de chaveiro. Cartas em chinês.",
      },
    ],
  },
  {
    game: "pokemon",
    slug: "30-anos-japao",
    name: "Coleção de 30 anos (japonês)",
    short: "30 anos (Japão)",
    // A loja cadastrou sem a etiqueta "(JAP)": o idioma está no nome.
    match: /30 anos japon[eê]s/i,
    aboutOnly: true,
    // Página oficial (https://www.30th.pokemon-card.com/product/m6a): "30th Celebration", código M6a.
    set: { name: "30th Celebration", code: "M6a" },
    summary: "Coleção de 30 anos de Pokémon, com as cartas impressas em japonês.",
    contents: [
      {
        match: /booster box/i,
        text: "20 pacotes com 6 cartas cada, 120 no total, todas foil. Em japonês.",
      },
      {
        // Página oficial (https://www.30th.pokemon-card.com/product/m6a): 6 cartas foil, 1 Energia
        // Básica garantida por pacote e 30 tipos de Pikachu foil. Não garante 1 Pikachu por pacote.
        match: /^booster\b/i,
        text: "1 pacote com 6 cartas, todas foil, com 1 Energia Básica garantida. A coleção tem 30 tipos de Pikachu foil. Em japonês.",
      },
    ],
  },
  {
    game: "pokemon",
    slug: "celebracao-30-anos",
    name: "Celebração de 30 Anos",
    short: "Celebração de 30 Anos",
    match: /celebra[cç][aã]o de 30 anos/i,
    summary:
      "Linha comemorativa dos 30 anos de Pokémon, franquia que estreou no Japão em 27 de fevereiro de 1996. No Brasil os produtos saem em português pela Copag, e a loja também traz itens da linha em inglês.",
    also: {
      title: "Também dos 30 anos",
      listId: "tambem_30_anos",
      match: /30 anos|30th celebration/i,
      first: /^booster (?!box|bundle|display).*japon[eê]s/i,
    },
    contents: POKEMON_30_YEARS,
  },
  {
    game: "pokemon",
    slug: "mega-forcas",
    name: "Box Coleção Mega Forças",
    short: "Mega Forças",
    match: /mega for[cç]as/i,
    summary:
      "Boxes de coleção em português da linha Mega Forças, uma para cada Pokémon de destaque, como Mega Darkrai e Mega Zeraora.",
    contents: [
      {
        match: /mega darkrai/i,
        language: "Português",
        text: "8 pacotes de booster com 6 cartas cada, 1 carta promocional foil do Mega Darkrai ex e 1 carta-código. São 49 cartas no total.",
      },
      {
        match: /mega zeraora/i,
        language: "Português",
        text: "8 pacotes de booster com 6 cartas cada, 1 carta promocional foil do Mega Zeraora ex e 1 carta-código. São 49 cartas no total.",
      },
    ],
  },
  {
    game: "onepiece",
    slug: "starter-decks-st31-st36",
    name: "Starter Decks ST-31 a ST-36",
    short: "Starter Decks ST-31 a ST-36",
    match: /\bST-?3[1-6]\b/i,
    summary:
      "Seis decks iniciais do One Piece Card Game lançados juntos em inglês, um para cada líder: ST-31 Monkey.D.Luffy (vermelho), ST-32 Roronoa Zoro (verde), ST-33 Kuzan (azul), ST-34 Charlotte Katakuri (roxo), ST-35 Sabo (vermelho/preto) e ST-36 Eustass \"Captain\" Kid (amarelo). É o jeito mais barato de começar a jogar com um deck pronto.",
    contents: [
      // Só estes quatro trazem o pacote: conferido na página da Bandai em 11/12/2026.
      {
        match: /\bST-?3[3-6]\b/i,
        language: "Inglês",
        text: "Deck pronto para jogar, com 51 cartas (1 líder e 50), 10 cartas DON!!, 1 tapete de jogo e 1 pacote OP-16. Cartas em inglês.",
      },
      { match: /deck/i, text: "Deck pronto para jogar, montado em torno do líder da cor indicada no nome." },
    ],
  },
  // G1018 R5: só o "Sobre" na caixa, no pacote e no DP-13, que passam a se citar em
  // "Mais produtos de OP18". O "O que vem" dos três é o mesmo de antes, só mudou de lugar.
  // O case fica fora. Fonte: https://en.onepiece-cardgame.com/products/op18.html (Bandai,
  // lida pelo Designer em 23/12/2026); trecho em review/lotes/g1018/fonte-op18-bandai.txt.
  {
    game: "onepiece",
    slug: "op18",
    name: "OP-18 — The Dominance of God",
    short: "OP18",
    released: "2026-11-20",
    match: /^(?!case\b).*\b(op[- ]?18|dp-?13)\b/i,
    aboutOnly: true,
    summary:
      "Décima oitava coleção de boosters do One Piece Card Game, lançada em inglês em 20 de novembro de 2026. Os temas são Water Seven e os Holy Knights of God: Saint Gunko e Saint Shamrock estreiam no jogo, e a carta Super Alt Art é da Nico Robin.",
    contents: [
      {
        match: /double pack.*\bDP-?13\b/i,
        language: "Inglês",
        text: "1 Double Pack: 2 pacotes OP-18 com 12 cartas cada e 1 carta DON!!, de 2 modelos. Cartas em inglês.",
      },
      // Só a edição em inglês: a japonesa tem 6 cartas por pacote. A quantidade do case não tem fonte.
      {
        match: /^booster one piece op-?18\b/i,
        language: "Inglês",
        text: "1 pacote com 12 cartas. Em inglês.",
      },
      {
        match: /^booster box one piece op-?18\b/i,
        language: "Inglês",
        text: "24 pacotes com 12 cartas cada, 288 no total. Em inglês.",
      },
    ],
  },
  {
    game: "riftbound",
    slug: "vendetta",
    name: "Vendetta",
    short: "Vendetta",
    nameEN: "Vendetta",
    released: "2026-07-31",
    match: /vendetta/i,
    summary:
      "Quarta coleção do Riftbound, o TCG de League of Legends, lançada em inglês em 31 de julho de 2026.",
    contents: [{ match: /caixa de booster|booster box/i, text: "24 pacotes de booster de 14 cartas cada." }],
  },
];

// O que vem nos produtos que não são de nenhuma coleção acima. Cada linha foi conferida
// na página do fabricante ou na embalagem em 11/12/2026 e vale só para aquele produto e
// idioma. O que a fonte não diz (cartas por pacote, acessórios) fica de fora do texto.
const OTHER_CONTENTS: Record<string, BoxContents[]> = {
  pokemon: [
    {
      match: /batalha de liga.*mega greninja ex/i,
      language: "Português",
      text: "Baralho pronto de 60 cartas, caixa de baralho e contadores de dano. Não traz pacotes de booster.",
    },
    {
      match: /cole[cç][aã]o de torneios.*mega rayquaza ex/i,
      language: "Português",
      text: "10 pacotes de booster com 6 cartas cada e 6 cartas promocionais. São 66 cartas no total.",
    },
    // Os pacotes e os adesivos ficam de fora até a loja olhar a embalagem.
    {
      match: /ilustra[cç][aã]o parceiro inicial - s[eé]rie 3\b/i,
      language: "Português",
      text: "21 cartas no total, 3 delas promocionais.",
    },
    {
      match: /\bmega dream bb\b/i,
      language: "Japonês",
      untagged: true,
      text: "10 pacotes com 10 cartas cada, 100 no total. Em japonês.",
    },
    {
      match: /storm emeralda booster box/i,
      language: "Japonês",
      text: "30 pacotes com 5 cartas cada, 150 no total. Em japonês.",
    },
    {
      match: /^\(CHN\) gem badge vol\.?\s*0?2\b/i,
      text: "3 pacotes de 4 cartas, um de cada GEM Pack (Vol.4, Vol.5 e Vol.6), e 1 broche sortido, entre 52 modelos. Cartas em chinês simplificado.",
    },
    {
      match: /^(?!.*pok[eé]mon center).*treinador avan[cç]ado.*evolu[cç][oõ]es prism[aá]ticas/i,
      language: "Inglês",
      text: "9 pacotes de booster e 1 carta promocional do Eevee.",
    },
  ],
  onepiece: [
    {
      match: /double pack.*\bDP-?12\b/i,
      language: "Inglês",
      text: "1 Double Pack: 2 pacotes OP-17 e 1 carta DON!!, de 2 modelos. Cartas em inglês.",
    },
    {
      match: /gift collection.*heroines/i,
      language: "Inglês",
      untagged: true,
      text: "2 pacotes EB-05, 70 sleeves especiais e 10 cartas promocionais, uma de cada modelo.",
    },
    {
      match: /base shop limited card collection vol\.?\s*1\b/i,
      language: "Japonês",
      text: "6 cartas: Luffy ST21-001, Enel OP05-098, Perona OP08-021, Chopper OP08-001, Sugar OP10-003 e Usopp OP10-042. Não traz pacotes de booster.",
    },
    {
      match: /playmat base shop limited vol\.?\s*2\b.*five elders/i,
      language: "Japonês",
      untagged: true,
      text: '1 playmat e 1 carta de Estágio "The Empty Throne".',
    },
    {
      match: /playmat oficial edi[cç][aã]o limitada vol\.?\s*5\b.*luffy/i,
      language: "Inglês",
      untagged: true,
      text: "1 playmat e 1 carta do Luffy.",
    },
    {
      match: /strong pack saikyo jump/i,
      language: "Japonês",
      untagged: true,
      text: "1 pacote com 3 cartas, em japonês. São 3 modelos de carta ao todo.",
    },
    {
      match: /meat luffy shonen jump/i,
      language: "Japonês",
      text: "1 carta Monkey D. Luffy P-159, em japonês. Foi brinde da revista Weekly Shonen Jump nº 33, de 13/07/2026.",
    },
  ],
  riftbound: [
    {
      match: /^booster box radiance\b/i,
      language: "Inglês",
      untagged: true,
      text: "24 pacotes de booster com 14 cartas cada: 7 comuns, 3 incomuns, 2 foil raras ou melhores, 1 foil de qualquer raridade e 1 ficha.",
    },
  ],
};

export interface FormatInfo {
  label: string;
  /** Como o formato entra numa frase: "booster box, deck e case". Sem ela, ver FORMAT_WORDS. */
  word?: string;
  match: RegExp;
  text: string;
}

export const FORMAT_GUIDE: FormatInfo[] = [
  {
    label: "Booster Box",
    word: "booster box",
    match: /caixa de booster|booster box|box display/i,
    text: "A caixa display fechada com os pacotes de booster da coleção. É o menor preço por pacote e a escolha de quem quer abrir em quantidade ou guardar lacrado.",
  },
  {
    label: "Elite Trainer Box (Coleção Treinador Avançado)",
    word: "ETB",
    match: /\betb\b|elite trainer|treinador avan[cç]ado/i,
    text: "Caixa de colecionador com pacotes de booster, carta promocional, sleeves, cartas de energia, dados e marcadores. Boa para presentear e para quem está montando a primeira coleção.",
  },
  {
    label: "Blister",
    word: "blister",
    match: /blister/i,
    text: "Pacotes de booster lacrados numa cartela, em geral com uma carta promocional. A entrada mais barata para abrir boosters ou dar de presente.",
  },
  {
    label: "Box de coleção e kits",
    match: /box cole[cç][aã]o|kit colecion/i,
    text: "Produtos especiais de um Pokémon ou tema, procurados por colecionadores. Nem toda box traz pacotes de booster: o conteúdo muda de produto para produto e está na página de cada um.",
  },
  {
    label: "Combo de pacotes",
    word: "combo de pacotes",
    match: /combo de pacotes|booster bundle/i,
    text: "Vários pacotes de booster da mesma coleção vendidos juntos numa só embalagem, sem acessórios.",
  },
  {
    label: "Deck",
    word: "deck",
    match: /\bdeck\b/i,
    text: "Baralho pronto para jogar, montado em torno de um líder ou tema. O jeito mais simples de aprender o jogo e já sentar na mesa.",
  },
];

type CollectionItem = { game: string; name: string; language?: string };

function belongs(c: SealedCollection, item: CollectionItem): boolean {
  return c.game === item.game && c.match.test(item.name) && (!c.language || item.language === c.language);
}

export function collectionOf(item: CollectionItem): SealedCollection | undefined {
  return SEALED_COLLECTIONS.find((c) => belongs(c, item));
}

/** G890: "30th Celebration (M6a)", só para a coleção que tem o set oficial. */
export function setLabelOf(item: CollectionItem): string | undefined {
  const set = collectionOf(item)?.set;
  return set ? `${set.name} (${set.code})` : undefined;
}

/** Collections with a page of their own; an aboutOnly one does not open. */
export function collectionBySlug(game: string, slug: string): SealedCollection | undefined {
  return SEALED_COLLECTIONS.find((c) => !c.aboutOnly && c.game === game && c.slug === slug);
}

export function hasCollectionPage(collection: SealedCollection, siblings: number): boolean {
  return !collection.aboutOnly && siblings >= MIN_COLLECTION_ITEMS;
}

export function contentsOf(item: CollectionItem): string | undefined {
  const lines = collectionOf(item)?.contents ?? OTHER_CONTENTS[item.game] ?? [];
  return lines.find(
    (c) =>
      c.match.test(item.name) &&
      (!c.language || c.language === item.language || (c.untagged === true && !item.language)),
  )?.text;
}

// G1003: a caixa e o pacote avulso dela, para o "Prefere 1 pacote?" da página da caixa e o
// "Prefere a caixa?" da página do pacote. O par é pelo slug exato: o case e o Double Pack da
// mesma coleção ficam fora. Os links A01–A05 não passam por aqui.
const SINGLE_PACK_OF: Record<string, string> = {
  "pokemon-30th-jap-booster-box": "pokemon-30th-booster-jp",
  "onepiece-booster-box-one-piece-op18-the-dominance-of-god": "onepiece-booster-one-piece-op18-the-dominance-of-god",
};

/** À venda: no catálogo, sem esgotado e sem pré-venda. Leva o preço no Pix do sistema. */
function onSale(slug: string | undefined, sealed: Sealed[]): { slug: string; price: number } | undefined {
  const item = slug ? sealed.find((s) => s.slug === slug) : undefined;
  return item && !item.soldOut && !item.shipsFrom ? { slug: item.slug, price: item.price } : undefined;
}

/** G1003: o pacote avulso da caixa, só se estiver à venda (sem esgotado e sem pré-venda). */
export function singlePackOf(box: { slug: string }, sealed: Sealed[]): { slug: string; price: number } | undefined {
  return onSale(SINGLE_PACK_OF[box.slug], sealed);
}

/** G1003: o caminho de volta, a caixa do pacote avulso, só se ela estiver à venda. */
export function boxOfPack(pack: { slug: string }, sealed: Sealed[]): { slug: string; price: number } | undefined {
  return onSale(Object.keys(SINGLE_PACK_OF).find((box) => SINGLE_PACK_OF[box] === pack.slug), sealed);
}

/** G1003: o link do par da página, com o rótulo. Uma página tem no máximo um dos dois. */
export function pairLinkOf(
  item: { slug: string },
  sealed: Sealed[],
): { slug: string; price: number; label: string } | undefined {
  const pack = singlePackOf(item, sealed);
  if (pack) return { ...pack, label: "Prefere 1 pacote?" };
  const box = boxOfPack(item, sealed);
  return box ? { ...box, label: "Prefere a caixa?" } : undefined;
}

/** Frase que o texto de "o que vem" e o aviso põem em destaque. */
export const NO_BOOSTER = "Não traz pacotes de booster.";

/** G1010: todas as linhas de "o que vem" da tabela, para o teste rodar a regra curta em cada uma. */
export function contentsTexts(): string[] {
  return [...SEALED_COLLECTIONS.flatMap((c) => c.contents), ...Object.values(OTHER_CONTENTS).flat()].map(
    (c) => c.text,
  );
}

/** G1010: a linha curta cabe no card a 320 em até 2 linhas e na página em 1. */
export const SHORT_CONTENTS_MAX = 28;
const SEM_PACOTES = ", sem pacotes";

/**
 * G1010: a linha curta do "o que vem" ("3 pacotes + 1 carta promo"), tirada do texto
 * da tabela por regra, sem texto escrito por produto. Sem número de cartas ou de
 * pacotes no texto, não há linha.
 */
export function shortContentsOf(text: string | undefined): string | undefined {
  if (!text) {
    return undefined;
  }
  const noPacks = text.includes(NO_BOOSTER);
  const parts: string[] = [];
  const deck = /^(?:Baralho|Deck) pronto\D*?(\d+) cartas\b/.exec(text);
  if (deck) {
    parts.push(`${deck[1]} cartas`);
  }
  const packs = noPacks ? null : /\b(\d+) (pacotes?)\b/.exec(text);
  if (packs) {
    parts.push(`${packs[1]} ${packs[2]}`);
  }
  const cards = deck || packs ? null : /^(\d+) cartas?\b/.exec(text);
  // #490: o texto abre com "1 carta …". Com "brinde" ou "promocional", essa carta é a promo.
  const oneCard = cards?.[1] === "1";
  const oneCardPromo = oneCard && /\b(?:brinde|promocional)\b/i.test(text);
  if (cards && !oneCardPromo) {
    parts.push(oneCard ? "1 carta" : `${cards[1]} cartas`);
  }
  const promo = oneCardPromo ? ["1 carta", "1"] : /\b(\d+) cartas? promocion(?:al|ais)\b/.exec(text);
  if (promo) {
    parts.push(promo[1] === "1" ? "1 carta promo" : `${promo[1]} cartas promo`);
  }
  let line = parts.join(" + ");
  // Só promo, e a tabela diz que não traz pacotes: a linha diz também, se couber.
  if (parts.length === 1 && promo && noPacks && line.length + SEM_PACOTES.length <= SHORT_CONTENTS_MAX) {
    line += SEM_PACOTES;
  }
  while (line.length > SHORT_CONTENTS_MAX && parts.length > 1) {
    parts.pop();
    line = parts.join(" + ");
  }
  return line && line.length <= SHORT_CONTENTS_MAX ? line : undefined;
}

// Aviso acima do botão de comprar, só onde o nome ou a foto engana. "Box Coleção"
// parece trazer booster (conferido no Pokémon Center Online do Japão em 11/12/2026); os
// baralhos também não trazem, mas o nome deles já diz que são baralho. A foto da Mini
// Lata é do expositor com 10, e o quadro "O que vem" fica bem abaixo do botão no celular.
const NOTICES: BoxContents[] = [
  {
    match: /pok[eé]mon center (hiroshima|tohoku)/i,
    language: "Japonês",
    text: `${NO_BOOSTER} Vem com 1 carta, caixa, 64 sleeves e deck case.`,
  },
  {
    match: /mini lata.*celebra[cç][aã]o de 30 anos/i,
    language: "Português",
    text: "O preço é de 1 lata. A foto mostra o expositor.",
  },
];

export function noticeOf(item: CollectionItem): string | undefined {
  if (item.game !== "pokemon") {
    return undefined;
  }
  return NOTICES.find((n) => n.match.test(item.name) && n.language === item.language)?.text;
}

/** O que a barra de comprar diz no lugar do nome: a 1ª frase do aviso, que ela pode tapar. */
export function barTitleOf(item: CollectionItem): string | undefined {
  return noticeOf(item)?.split(".")[0];
}

export function collectionItems(collection: SealedCollection, sealed: Sealed[]): Sealed[] {
  return sealed.filter((s) => belongs(collection, s));
}

export const MIN_COLLECTION_ITEMS = 2;

export function collectionPath(collection: SealedCollection): string {
  return `/selado/${collection.game}/${collection.slug}`;
}

export function liveCollections(sealed: Sealed[], game?: string): { collection: SealedCollection; items: Sealed[] }[] {
  return SEALED_COLLECTIONS.filter((c) => !c.aboutOnly && (!game || c.game === game))
    .map((collection) => ({ collection, items: collectionItems(collection, sealed) }))
    .filter((c) => c.items.length >= MIN_COLLECTION_ITEMS);
}

export interface SealedShelf {
  game: string;
  slug: string;
  name: string;
  /** Um e vários, para contar: "6 selados Pokémon em japonês". */
  count: [string, string];
  short: string;
  title: string;
  test: (s: Sealed) => boolean;
  summary: string;
  faq: { q: string; a: string }[];
  /**
   * Landing page of an ad, a cut of another shelf: it opens by its address only.
   * It stays out of the links, the sitemap and llms.txt (liveShelves), and out of
   * search (noindex), so it does not compete with the full shelf.
   */
  adOnly?: boolean;
}

const named = (re: RegExp) => (s: Sealed) => re.test(s.name);

// The Liga tag ("(JAP)", "(ING)") fills s.language, but some products are registered
// without it: the name says "Japonês"/"Japonesa", or the set only exists in Japanese
// (Mega Dream ex, M2a). Only the shelf reads this; s.language stays as it was, because
// it also goes into the feed, the product text and the analytics.
const JAPANESE_NAME = /japon[eê]s(a|as|es)?(?![a-zà-ú])/i;
const JAPANESE_ONLY_SET = /\bmega dream\b/i;

const isJapanese = (s: Sealed) =>
  s.language === "Japonês" || (!s.language && (JAPANESE_NAME.test(s.name) || JAPANESE_ONLY_SET.test(s.name)));

const isChinese = named(/\(CHN\)|gem pack|\bCSV\d/i);

export const SEALED_SHELVES: SealedShelf[] = [
  {
    game: "pokemon",
    slug: "booster-box",
    name: "Booster Box Pokémon",
    count: ["booster box Pokémon", "booster boxes Pokémon"],
    short: "Booster Box",
    title: "Booster Box Pokémon: caixas de booster lacradas e preços",
    test: named(/caixa de booster|booster box|box display/i),
    summary:
      "A booster box é a caixa display fechada com os pacotes de booster de uma coleção. Nas coleções principais em português e inglês são 36 pacotes; caixas japonesas e chinesas têm contagens próprias, informadas em cada produto. É o menor preço por pacote e o formato preferido de quem abre em quantidade ou guarda lacrado.",
    faq: [
      {
        q: "Quantos pacotes vêm numa booster box de Pokémon?",
        a: "Nas coleções principais em português e inglês, 36 pacotes de booster. Linhas especiais e caixas japonesas ou chinesas trazem outra quantidade, indicada na página de cada produto.",
      },
      {
        q: "Booster box ou ETB: qual comprar?",
        a: "A booster box entrega mais pacotes por real e nada além de pacotes. A ETB (Coleção Treinador Avançado) tem menos pacotes, mas vem com carta promocional, sleeves, energias, dados e uma caixa organizadora.",
      },
    ],
  },
  {
    game: "pokemon",
    slug: "elite-trainer-box",
    name: "Elite Trainer Box (ETB) Pokémon",
    count: ["Elite Trainer Box (ETB) Pokémon", "Elite Trainer Boxes (ETB) Pokémon"],
    short: "Elite Trainer Box",
    title: "Elite Trainer Box (ETB) Pokémon: Coleção Treinador Avançado",
    test: named(/\betb\b|elite trainer|treinador avan[cç]ado/i),
    summary:
      "A Elite Trainer Box, vendida em português como Coleção Treinador Avançado, é a caixa de colecionador de cada coleção: pacotes de booster, carta promocional, sleeves, cartas de energia, dados e marcadores numa caixa que serve de organizador.",
    faq: [
      {
        q: "ETB e Coleção Treinador Avançado são a mesma coisa?",
        a: "Sim. Coleção Treinador Avançado é o nome em português do produto que em inglês se chama Elite Trainer Box, ou ETB.",
      },
      {
        q: "O que vem numa ETB de Pokémon?",
        a: "Nas coleções principais: 9 pacotes de booster, 1 carta promocional, sleeves, cartas de energia, dados e marcadores, numa caixa que serve de organizador. Edições comemorativas podem variar, e o conteúdo está na página de cada produto.",
      },
    ],
  },
  {
    game: "pokemon",
    slug: "blister",
    name: "Blister Pokémon",
    count: ["blister Pokémon", "blisters Pokémon"],
    short: "Blister",
    title: "Blister Pokémon: triplo, quádruplo e duplo com carta promocional",
    test: named(/blister/i),
    summary:
      "O blister é a cartela lacrada com alguns pacotes de booster e, em geral, uma carta promocional. É a entrada mais barata para abrir boosters de uma coleção ou dar de presente.",
    faq: [
      {
        q: "Qual a diferença entre blister triplo e quádruplo?",
        a: "O triplo traz 3 pacotes de booster e 1 carta promocional; o quádruplo, 4 pacotes e 1 carta promocional. A carta promocional muda de um para o outro, e ela costuma decidir a escolha de quem coleciona.",
      },
    ],
  },
  {
    game: "pokemon",
    slug: "combo-de-pacotes",
    name: "Combo de Pacotes de Booster Pokémon",
    count: ["combo de pacotes de booster Pokémon", "combos de pacotes de booster Pokémon"],
    short: "Combo de Pacotes",
    title: "Combo de Pacotes Pokémon: vários boosters numa só embalagem",
    test: named(/combo de pacotes|booster bundle/i),
    summary:
      "O combo de pacotes junta vários boosters da mesma coleção numa só embalagem, sem acessórios. Fica entre o blister e a booster box em quantidade e em preço por pacote.",
    faq: [
      {
        q: "Quantos pacotes vêm no Combo de Pacotes de Booster?",
        a: "Nas coleções principais em português, 18 pacotes de booster, metade de uma booster box. Edições comemorativas podem trazer outra quantidade, indicada na página do produto.",
      },
    ],
  },
  {
    game: "pokemon",
    slug: "box-de-colecao",
    name: "Box de Coleção e Kits Pokémon",
    count: ["box de coleção ou kit Pokémon", "boxes de coleção e kits Pokémon"],
    short: "Box de Coleção",
    title: "Box de Coleção Pokémon: boxes temáticos e kits colecionáveis",
    test: named(/box cole[cç][aã]o|kit colecion|cole[cç][aã]o com p[oô]ster/i),
    summary:
      "Boxes de coleção e kits são produtos especiais dedicados a um Pokémon ou a um tema, procurados por colecionadores e para presente. Nem toda box traz pacotes de booster: o conteúdo muda de produto para produto e está na página de cada um.",
    faq: [
      {
        q: "O que vem numa box de coleção de Pokémon?",
        a: "Varia de uma box para outra, e nem toda box traz pacotes de booster. O conteúdo de cada uma está na página do produto.",
      },
    ],
  },
  {
    game: "pokemon",
    slug: "japones",
    name: "Selados Pokémon em japonês",
    count: ["selado Pokémon em japonês", "selados Pokémon em japonês"],
    short: "Japonês",
    title: "Pokémon japonês selado: booster box e boxes do Pokémon Center",
    test: isJapanese,
    summary:
      "Produtos selados de Pokémon impressos em japonês, importados lacrados de origem. O Japão recebe coleções e boxes que não saem em português, como as boxes das lojas Pokémon Center.",
    faq: [
      {
        q: "Carta de Pokémon em japonês vale para jogar no Brasil?",
        a: "Não em torneio oficial: fora da Ásia, cartas em japonês não são aceitas, e no Brasil se joga com português e inglês. Produto japonês é comprado para coleção.",
      },
    ],
  },
  {
    game: "pokemon",
    slug: "ingles",
    name: "Selados Pokémon em inglês",
    count: ["selado Pokémon em inglês", "selados Pokémon em inglês"],
    short: "Inglês",
    title: "Pokémon em inglês selado: Elite Trainer Box e Pokémon Center",
    test: (s) => s.language === "Inglês",
    summary:
      "Produtos selados de Pokémon impressos em inglês, importados lacrados de origem. Aqui ficam as Elite Trainer Box (no Brasil, Coleção Treinador Avançado) em inglês, incluindo as versões das lojas Pokémon Center.",
    faq: [
      {
        q: "Elite Trainer Box em inglês e Coleção Treinador Avançado são a mesma coisa?",
        a: "É o mesmo tipo de produto: Coleção Treinador Avançado é o nome em português da Elite Trainer Box, ou ETB. Nesta página, todas têm as cartas impressas em inglês.",
      },
      {
        q: "Carta de Pokémon em inglês vale para jogar no Brasil?",
        a: "Sim. No Brasil se joga com cartas em português e em inglês.",
      },
    ],
  },
  {
    game: "pokemon",
    slug: "portugues",
    name: "Selados Pokémon em português",
    count: ["selado Pokémon em português", "selados Pokémon em português"],
    short: "Português",
    title: "Pokémon em português selado: booster box, blister e box de coleção",
    // The "(PT-BR)" tag of the Liga is what fills s.language with "Português".
    test: (s) => s.language === "Português",
    summary:
      "Produtos selados de Pokémon com as cartas impressas em português, a edição oficial vendida no Brasil: booster boxes, combos de pacotes, blisters, boxes de coleção e baralhos das coleções mais recentes, lacrados de fábrica.",
    faq: [
      {
        q: "Carta de Pokémon em português vale para jogar no Brasil?",
        a: "Sim. No Brasil se joga com cartas em português e em inglês.",
      },
    ],
  },
  {
    game: "pokemon",
    slug: "chines",
    name: "Selados Pokémon em chinês",
    count: ["selado Pokémon em chinês", "selados Pokémon em chinês"],
    short: "Chinês",
    title: "Pokémon chinês selado: GEM Pack e kits em chinês simplificado",
    test: isChinese,
    summary:
      "Produtos selados de Pokémon impressos em chinês simplificado, feitos para o mercado chinês e importados lacrados. Inclui linhas que só existem nesse idioma, como os GEM Pack.",
    faq: [
      {
        q: "O que é o GEM Pack de Pokémon?",
        a: "É uma linha de boosters do mercado chinês, em chinês simplificado, com pacotes pequenos de 4 cartas, todas foil. Cada volume é uma caixa diferente, com sua própria seleção de artes.",
      },
      {
        q: "Carta de Pokémon em chinês vale para jogar no Brasil?",
        a: "Não em torneio oficial: no Brasil se joga com cartas em português e inglês. Produto chinês é comprado para coleção.",
      },
    ],
  },
  {
    game: "pokemon",
    slug: "chines-disponiveis",
    name: "Selados Pokémon em chinês, disponíveis agora",
    count: ["selado Pokémon em chinês", "selados Pokémon em chinês"],
    short: "Chinês",
    title: "Selados Pokémon em chinês, disponíveis agora",
    test: (s) => isChinese(s) && !s.shipsFrom,
    summary:
      "Produtos selados de Pokémon impressos em chinês simplificado, feitos para o mercado chinês, importados lacrados e em estoque agora.",
    faq: [
      {
        q: "O que é o GEM Pack de Pokémon?",
        a: "É uma linha de boosters do mercado chinês, em chinês simplificado, com pacotes pequenos de 4 cartas, todas foil. Cada volume é uma caixa diferente, com sua própria seleção de artes.",
      },
      {
        q: "Carta de Pokémon em chinês vale para jogar no Brasil?",
        a: "Não em torneio oficial: no Brasil se joga com cartas em português e inglês. Produto chinês é comprado para coleção.",
      },
    ],
    adOnly: true,
  },
  {
    game: "onepiece",
    slug: "promos-japonesas",
    name: "Promos e itens japoneses de One Piece",
    count: ["item japonês ou promo de One Piece", "promos e itens japoneses de One Piece"],
    short: "Promos japonesas",
    title: "One Piece Card Game: promos japonesas e itens Base Shop",
    test: named(/promo|base shop/i),
    summary:
      "Cartas promocionais e itens de edição limitada do One Piece Card Game vindos do Japão, como promos de revista e produtos da linha Base Shop. Saem em tiragem pequena e chegam ao Brasil em pouca quantidade.",
    faq: [],
  },
];

/** O idioma do produto, também quando a loja cadastrou sem a etiqueta e ele está no nome. */
export function languageOf(s: Sealed): string | undefined {
  return s.language ?? (isJapanese(s) ? "Japonês" : isChinese(s) ? "Chinês" : undefined);
}

/** O bloco "também" da página da coleção: só o que está à venda. Sem nada, não aparece. */
export function alsoInCollection(
  collection: SealedCollection,
  sealed: Sealed[],
): { title: string; listId: string; text: string; items: Sealed[] } | undefined {
  const { also } = collection;
  if (!also) {
    return undefined;
  }
  const items = sealed
    .filter((s) => s.game === collection.game && also.match.test(s.name) && !belongs(collection, s))
    .sort((a, b) => Number(also.first.test(b.name)) - Number(also.first.test(a.name)) || a.price - b.price);
  if (items.length === 0) {
    return undefined;
  }
  const count = `${items.length} ${items.length === 1 ? "produto" : "produtos"}`;
  // O texto só diz os idiomas quando valem para tudo que o bloco mostra.
  const languages = [...new Set(items.map(languageOf))];
  const text = languages.includes(undefined)
    ? `${count}.`
    : `${count}, ${languages.map((l) => `em ${l!.toLowerCase()}`).join(" e ")}.`;
  return { title: also.title, listId: also.listId, text, items };
}

export function shelfBySlug(game: string, slug: string): SealedShelf | undefined {
  return SEALED_SHELVES.find((s) => s.game === game && s.slug === slug);
}

export function shelfPath(shelf: SealedShelf): string {
  return `/selado/${shelf.game}/${shelf.slug}`;
}

export function liveShelves(sealed: Sealed[], game?: string): { shelf: SealedShelf; items: Sealed[] }[] {
  return SEALED_SHELVES.filter((s) => !s.adOnly && (!game || s.game === game))
    .map((shelf) => ({ shelf, items: sealed.filter((s) => s.game === shelf.game && shelf.test(s)) }))
    .filter((s) => s.items.length >= MIN_COLLECTION_ITEMS);
}

/**
 * Atalhos do alto de /selado, para páginas que já existem. Os da frente são o que mais
 * se procura para presente. Página com menos de MIN_COLLECTION_ITEMS produtos não abre,
 * e o atalho some junto.
 */
const SHORTCUTS = [
  { label: "30 ANOS", slug: "celebracao-30-anos" },
  { label: "BLISTERS", slug: "blister" },
  { label: "ETB", slug: "elite-trainer-box" },
];

export function sealedShortcuts(sealed: Sealed[]): { label: string; href: string }[] {
  const open = new Map([
    ...liveCollections(sealed, "pokemon").map((c) => [c.collection.slug, collectionPath(c.collection)] as const),
    ...liveShelves(sealed, "pokemon").map((s) => [s.shelf.slug, shelfPath(s.shelf)] as const),
  ]);
  return SHORTCUTS.flatMap(({ label, slug }) => {
    const href = open.get(slug);
    return href ? [{ label, href }] : [];
  });
}

export function formatsIn(list: { name: string }[]): FormatInfo[] {
  return FORMAT_GUIDE.filter((f) => list.some((s) => f.match.test(s.name)));
}

// As palavras do guia e as que ele não separa: box de coleção e kit têm um texto
// só, mas uma loja com kit e sem box não pode prometer box.
const FORMAT_WORDS: { word: string; match: RegExp }[] = [
  ...FORMAT_GUIDE.flatMap((f) => (f.word ? [{ word: f.word, match: f.match }] : [])),
  { word: "box de coleção", match: /box cole[cç][aã]o/i },
  { word: "kit colecionável", match: /kit colecion/i },
  { word: "booster", match: /^booster\b(?! (box|bundle|display)\b)/i },
  { word: "case", match: /\bcase\b/i },
];

/** Os formatos à venda, em palavras de frase: ["booster box", "deck"]. `rest` diz se sobrou produto sem palavra. */
export function formatWords(list: { name: string }[]): { words: string[]; rest: boolean } {
  return {
    words: FORMAT_WORDS.filter((f) => list.some((s) => f.match.test(s.name))).map((f) => f.word),
    rest: list.some((s) => !FORMAT_WORDS.some((f) => f.match.test(s.name))),
  };
}

export function releaseLabel(date: string): string {
  const [y, m, d] = date.split("-");
  return `${d}/${m}/${y}`;
}
