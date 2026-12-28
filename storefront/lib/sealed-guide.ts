import type { FaqItem } from "@/lib/seo";
import type { Sealed } from "@/lib/types";

export interface BoxContents {
  match: RegExp;
  /** Só para o produto neste idioma: a quantidade muda de um idioma para outro. */
  language?: string;
  /** A loja cadastrou sem a etiqueta de idioma: vale também quando o produto não diz qual é. */
  untagged?: boolean;
  text: string;
  /** G1221: o bloco "Sobre a caixa", só na página deste produto, acima do "Sobre {coleção}". */
  about?: string;
  /**
   * Frase que fecha o "Sobre a caixa" só quando o produto citado está à venda na mesma
   * coleção (em "Mais produtos de ..."): a página não aponta para o que não está lá.
   */
  aboutSibling?: { match: RegExp; text: string };
  /** G1221: perguntas só deste produto, logo depois de "O que vem no ...". */
  faq?: FaqItem[];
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
   * G1198: o pacote avulso e a caixa da coleção se citam logo abaixo do preço, e o título do
   * pacote diz "(1 pacote)". Só o OP18: o Radiance espera o idioma do Jairo.
   */
  packAndBox?: boolean;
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
// 11/12/2026 e vale só para aquele produto e idioma. A ETB Pokémon Center está na coleção
// "pokemon-center-ingles", mais abaixo (G1321).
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
    // G1321: a lista oficial, lida em 26/12/2026 em
    // https://www.pokemon.com/us/pokemon-tcg/product-gallery/30th-celebration-elite-trainer-box
    // O código do TCG Live entra como lá (CEO 26/12), sem prometer mais: a caixa é lacrada.
    text: "9 pacotes de booster 30th Celebration, 1 carta promo full-art com uma ilustração de 30 Nidorinas, 16 cartas de Energia Básica foil, 65 sleeves (protetores), 1 guia do jogador, 6 dados de contador de dano, 1 dado de cara ou coroa, 1 moeda de plástico, 1 caixa com 6 divisórias e 1 código do Pokémon TCG Live.",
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
      // G1222: o pacote avulso ("(CHN) Booster - Gem Pack Vol.2") vem antes das linhas por volume, que são das caixas.
      {
        match: /^(\(\w+\)\s*)?(booster|pacote)\b(?!\s*(box|bundle|display)\b)/i,
        text: "1 pacote com 4 cartas, todas foil, em chinês simplificado.",
      },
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
    // G1321: a lista oficial de cada ETB, lida em 26/12/2026 na pokemon.com (product-gallery):
    // mega-evolution-phantasmal-flames-pokemon-center-elite-trainer-box,
    // mega-evolution-ascended-heroes-pokemon-center-elite-trainer-box e
    // 30th-celebration-pokemon-center-elite-trainer-box. O código do TCG Live entra como lá
    // (CEO 26/12), sem prometer mais: a caixa é lacrada. As fotos conferem com cada versão.
    contents: [
      {
        match: /treinador avan[cç]ado.*fogo fantasmag[oó]rico/i,
        text: "11 pacotes de booster Mega Evolution—Phantasmal Flames, 1 carta promo full-art foil do Charcadet com o logo da Pokémon Center, 1 carta promo full-art foil do Charcadet, 65 sleeves (protetores), 40 cartas de Energia, 1 guia do jogador, 6 dados de contador de dano, 1 dado de cara ou coroa, 1 moeda de plástico, 1 caixa com 6 divisórias e 1 código do Pokémon TCG Live.",
      },
      {
        match: /treinador avan[cç]ado.*her[oó]is excelsos/i,
        text: "11 pacotes de booster Mega Evolution—Ascended Heroes, 1 carta promo full-art foil do Zekrom de N com o logo da Pokémon Center, 1 carta promo full-art foil do Zekrom de N, 65 sleeves (protetores), 40 cartas de Energia, 1 guia do jogador, 6 dados de contador de dano, 1 dado de cara ou coroa, 1 moeda de plástico, 1 caixa com 6 divisórias e 1 código do Pokémon TCG Live.",
      },
      {
        match: /treinador avan[cç]ado.*celebra[cç][aã]o de 30 anos/i,
        text: "11 pacotes de booster 30th Celebration, 1 carta promo full-art foil da Nidorina com o logo da Pokémon Center, 1 carta promo full-art foil da Nidorina, 16 cartas de Energia Básica foil, 65 sleeves (protetores), 1 guia do jogador, 6 dados de contador de dano, 1 dado de cara ou coroa, 1 moeda de plástico, 1 caixa com 6 divisórias e 1 código do Pokémon TCG Live.",
      },
    ],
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
    packAndBox: true,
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
      // G1221: texto próprio da box (Designer, design.md "G1221"; FAQ 2 na versão neutra do
      // Lead). Começa com "24 pacotes": o "(24 pacotes)" do título sai daqui (sealedPacks).
      {
        match: /^booster box one piece op-?18\b/i,
        language: "Inglês",
        text: "24 pacotes com 12 cartas cada, 288 no total. Em inglês. Os pacotes vêm dentro da caixa display fechada, com o lacre original de fábrica.",
        about:
          "A Booster Box OP18 é a caixa fechada da coleção The Dominance of God em inglês, com os 24 pacotes de uma vez. É para quem quer abrir a caixa inteira, montar deck com as cartas novas de Water Seven e dos Holy Knights of God, ou guardar a caixa lacrada. Ela sai da loja com o lacre de fábrica conferido.",
        aboutSibling: {
          match: /^booster one piece op-?18\b/i,
          text: "Quem quer só experimentar a coleção acha o pacote avulso logo abaixo, em Mais produtos de OP18.",
        },
        faq: [
          {
            q: "Booster Box ou pacote avulso de OP18: qual escolher?",
            a: "A Booster Box traz 24 pacotes na caixa fechada. É para quem vai abrir muitos pacotes de uma vez ou quer a caixa inteira lacrada. O pacote avulso é 1 pacote de 12 cartas e serve para experimentar a coleção. Os dois são da mesma edição em inglês.",
          },
          {
            q: "A caixa vem fechada?",
            a: "Vem. A caixa sai daqui com o lacre original de fábrica intacto, conferido antes do envio, e vai em embalagem reforçada com código de rastreio. Os 24 pacotes ficam dentro dela até você abrir.",
          },
          {
            q: "Dá para abrir a caixa e montar deck com ela?",
            a: "Dá. São 288 cartas da OP18 de uma vez, todas em inglês, um dos idiomas mais usados para jogar no Brasil. Saint Gunko e Saint Shamrock estreiam no jogo nesta coleção.",
          },
        ],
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
  // G1173: Radiance, conferida em 25/12/2026 no site oficial (playriftbound.com, "The Radiance
  // Overview"), no PDF da UVS Games para lojas e no press release da Riot de 23/10/2026. Os 24
  // pacotes da caixa vêm do título da loja; a quantidade do case não tem fonte, então ele fica
  // sem "O que vem". Nenhum texto diz o idioma: espera a resposta do Jairo (G104).
  {
    game: "riftbound",
    slug: "radiance",
    name: "Radiance",
    short: "Radiance",
    nameEN: "Radiance",
    released: "2026-10-23",
    match: /radiance/i,
    summary:
      "Quinta coleção do Riftbound, o TCG de League of Legends, lançada em 23 de outubro de 2026. São mais de 180 cartas, mais de 60 delas Showcase, com 9 Lendas novas, entre elas Ekko, Evelynn e Seraphine, e as mecânicas Deploy, Show Off e Disarm.",
    contents: [
      {
        match: /^booster box radiance\b/i,
        language: "Inglês",
        untagged: true,
        text: "24 pacotes de booster com 14 cartas cada: 7 comuns, 3 incomuns, 1 foil de qualquer raridade, 1 rara ou épica, 1 rara ou melhor e 1 ficha ou runa.",
      },
      {
        match: /^booster riftbound radiance\b/i,
        language: "Inglês",
        untagged: true,
        text: "1 pacote com 14 cartas: 7 comuns, 3 incomuns, 1 foil de qualquer raridade, 1 rara ou épica, 1 rara ou melhor e 1 ficha ou runa.",
      },
    ],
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
      // G1321: a lista oficial, lida em 26/12/2026 em
      // https://www.pokemon.com/us/pokemon-tcg/product-gallery/scarlet-violet-prismatic-evolutions-elite-trainer-box
      // O código do TCG Live entra como lá (CEO 26/12), sem prometer mais: a caixa é lacrada.
      text: "9 pacotes de booster Scarlet & Violet—Prismatic Evolutions, 1 carta promo full-art foil do Eevee, 65 sleeves (protetores) com Eevee como Pokémon Tera Estelar, 45 cartas de Energia, 1 guia do jogador, 6 dados de contador de dano, 1 dado de cara ou coroa, 2 marcadores de condição de plástico, 1 caixa com 4 divisórias e 1 código do Pokémon TCG Live.",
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
  // G1173: a caixa da Radiance foi para a coleção, com o texto conferido no site oficial.
  riftbound: [],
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

function contentsLine(item: CollectionItem): BoxContents | undefined {
  const lines = collectionOf(item)?.contents ?? OTHER_CONTENTS[item.game] ?? [];
  return lines.find(
    (c) =>
      c.match.test(item.name) &&
      (!c.language || c.language === item.language || (c.untagged === true && !item.language)),
  );
}

export function contentsOf(item: CollectionItem): string | undefined {
  return contentsLine(item)?.text;
}

/**
 * G1221: o "Sobre a caixa" do produto, quando tem. A frase do produto irmão só entra
 * quando ele está entre os outros à venda da coleção.
 */
export function aboutOf(item: CollectionItem, others: { name: string }[] = []): string | undefined {
  const line = contentsLine(item);
  if (!line?.about) {
    return undefined;
  }
  const sibling = line.aboutSibling;
  return sibling && others.some((o) => sibling.match.test(o.name)) ? `${line.about} ${sibling.text}` : line.about;
}

/** G1221: as perguntas próprias do produto, quando tem. */
export function extraFaqOf(item: CollectionItem): FaqItem[] {
  return contentsLine(item)?.faq ?? [];
}

// G1198: o pacote e a caixa, lidos do "O que vem" (fonte na entrada da coleção).
const ONE_PACK = /^1 pacote com (\d+) cartas\b/i;
const BOX_PACKS = /^(\d+) pacotes com \d+ cartas cada, (\d+) no total\b/i;
const SINGLE_BOOSTER = /^booster\s+(?!(box|bundle|case)\b)(?!.*\bdouble pack\b)\S/i;
const BOOSTER_BOX = /^booster box\b/i;

/** G1198: o pacote avulso ou a caixa de uma coleção com packAndBox. Fora dela, nada. */
export function packOrBox(item: CollectionItem): "pack" | "box" | undefined {
  if (!collectionOf(item)?.packAndBox) {
    return undefined;
  }
  const text = contentsOf(item) ?? "";
  if (SINGLE_BOOSTER.test(item.name) && ONE_PACK.test(text)) {
    return "pack";
  }
  if (BOOSTER_BOX.test(item.name) && BOX_PACKS.test(text)) {
    return "box";
  }
  return undefined;
}

/** G1198: "1 pacote com 12 cartas" ou "caixa lacrada com 24 pacotes (288 cartas)", para a descrição. */
export function packWords(item: CollectionItem): string | undefined {
  const kind = packOrBox(item);
  const text = contentsOf(item) ?? "";
  if (kind === "pack") {
    return `1 pacote com ${ONE_PACK.exec(text)?.[1]} cartas`;
  }
  if (kind === "box") {
    const m = BOX_PACKS.exec(text);
    return `caixa lacrada com ${m?.[1]} pacotes (${m?.[2]} cartas)`;
  }
  return undefined;
}

export interface PackOrBoxLink {
  /** "Quer a caixa?" ou "Só 1 pacote?" */
  lead: string;
  /** "Booster Box OP18, 24 pacotes" ou "Booster OP18" */
  name: string;
  /** Preço no Pix do outro produto, em centavos, do catálogo. */
  price: number;
  href: string;
}

type LinkItem = CollectionItem & Pick<Sealed, "slug" | "price" | "soldOut">;

/**
 * G1198: na página do pacote, a caixa da mesma coleção; na da caixa, o pacote. Só com os dois
 * à venda. Preço do catálogo, como o resto da página.
 */
export function packOrBoxLink(item: LinkItem, sealed: LinkItem[]): PackOrBoxLink | undefined {
  const kind = packOrBox(item);
  const collection = collectionOf(item);
  if (!kind || !collection || item.soldOut) {
    return undefined;
  }
  const want = kind === "pack" ? "box" : "pack";
  const other = sealed.find(
    (s) => s.slug !== item.slug && !s.soldOut && belongs(collection, s) && packOrBox(s) === want,
  );
  if (!other) {
    return undefined;
  }
  const href = `/selado/${other.slug}`;
  if (want === "box") {
    const packs = BOX_PACKS.exec(contentsOf(other) ?? "")?.[1];
    return { lead: "Quer a caixa?", name: `Booster Box ${collection.short}, ${packs} pacotes`, price: other.price, href };
  }
  return { lead: "Só 1 pacote?", name: `Booster ${collection.short}`, price: other.price, href };
}

/** Frase que o texto de "o que vem" e o aviso põem em destaque. */
export const NO_BOOSTER = "Não traz pacotes de booster.";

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
    title: "Booster Box Pokémon: caixas de booster lacradas",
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
    title: "ETB Pokémon: Coleção Treinador Avançado",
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
    title: "Blister Pokémon: triplo, quádruplo e duplo",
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
    title: "Combo de Pacotes Pokémon: vários boosters",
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
    title: "Box de Coleção Pokémon: boxes temáticos e kits",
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
    title: "Selado Pokémon japonês: box e Pokémon Center",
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
    title: "Pokémon em inglês selado: ETB e Pokémon Center",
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
    title: "Selado Pokémon em português: box, blister e kits",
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
    title: "Pokémon chinês selado: GEM Pack e kits",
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
    title: "One Piece: promos japonesas e itens Base Shop",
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
  // V18-5: "Desafio Estratégico - Megaevolução 6 - Reinado Delta (Kit Pré-Lançamento)".
  { word: "kit de pré-lançamento", match: /kit pr[eé][- ]lan[cç]amento/i },
  // V18-5: o "(CHN)" que fica no nome ("(CHN) Booster - Gem Pack Vol.2") não tira o booster.
  { word: "booster", match: /^(\(\w+\)\s*)?booster\b(?! (box|bundle|display)\b)/i },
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
