import type { Sealed, SealedDetail } from "@/lib/types";

// Lote 168b (G553, decisão do CEO de 13/12 sobre o Kit 6, G571 e G572). O que o site
// mostra a mais sobre um produto, por cima do catálogo: o nome da página (título e H1),
// a descrição do Google, a ficha e os links. O nome do catálogo continua no carrinho, no
// pedido e no feed. Nada aqui tem preço, estoque ou prazo: isso sai sempre do catálogo.

export interface SiteLink {
  label: string;
  href: string;
}

export interface SitePage {
  /** O nome que a página mostra (título, H1, JSON-LD). */
  name: string;
  /** A descrição do Google, sem preço. */
  description: string;
  /** A ficha, antes das linhas que o catálogo já monta (JOGO, GARANTIA…). Chave sem acento: fonte pixel. */
  specs: { key: string; value: string }[];
  links: SiteLink[];
}

/**
 * Um kit só do site: N unidades de um produto do catálogo, numa página própria. Não é o
 * cadastro de kits do painel (?kit=N), que tem preço digitado: aqui o preço é sempre N
 * vezes o do produto, no Pix e no cartão, o estoque é o dele e o carrinho recebe N
 * unidades dele.
 */
export interface SitePack extends SitePage {
  slug: string;
  /** O produto do catálogo que vai no carrinho. */
  base: string;
  units: number;
  /** O nome curto, para a barra do celular. */
  short: string;
  /** O que vem e o idioma, embaixo do nome (G613). Do kit, não do pacote avulso. */
  boxLine: string;
  /** O texto do "O que vem" e da pergunta "O que vem no kit?". Do kit, não do pacote avulso. */
  contents: string;
}

const BOOSTER_30_JP = "pokemon-30th-booster-jp";
const KIT_6_30_JP = "kit-6-boosters-pokemon-30th-celebration-jp";

// Conteúdo do pacote, só com o que a página oficial diz (https://www.30th.pokemon-card.com/product/m6a):
// 6 cartas foil por pacote, 1 Energia Básica garantida em cada um e 30 tipos de Pikachu foil
// na coleção. Ela não garante 1 Pikachu por pacote.
const PACK_30_JP = [
  { key: "EDICAO", value: "30th Celebration (M6a), Celebração de 30 Anos" },
  { key: "IDIOMA", value: "Japonês" },
];

const LINKS_30 = [
  { label: "Celebração de 30 Anos: todos os selados", href: "/selado/pokemon/celebracao-30-anos" },
  { label: "Selados de Pokémon em japonês", href: "/selado/pokemon/japones" },
];

export const SITE_PACKS: readonly SitePack[] = [
  {
    slug: KIT_6_30_JP,
    base: BOOSTER_30_JP,
    units: 6,
    name: "Kit 6 Boosters Pokémon 30th Celebration (M6a) Japonês",
    short: "Kit 6 boosters 30th JP",
    boxLine: "6 pacotes de 6 cartas foil · Japonês",
    contents:
      "6 pacotes com 6 cartas cada, 36 no total, todas foil. Cada pacote tem 1 Energia Básica garantida. A coleção tem 30 tipos de Pikachu foil. Em japonês.",
    description:
      "Kit com 6 boosters lacrados de Pokémon 30th Celebration (M6a) em japonês, da coleção Celebração de 30 Anos. Cada pacote tem 6 cartas, todas foil, com 1 Energia Básica garantida. A coleção tem 30 tipos de Pikachu foil. O preço do kit é sempre 6 vezes o do booster avulso. Retire na loja em Goiânia ou receba em todo o Brasil.",
    specs: [
      ...PACK_30_JP,
      { key: "PACOTES", value: "6 boosters lacrados" },
      { key: "CARTAS POR PACOTE", value: "6, todas foil" },
    ],
    links: [{ label: "Booster Avulso Pokémon 30th Celebration (M6a) Japonês", href: `/selado/${BOOSTER_30_JP}` }, ...LINKS_30],
  },
];

export const SITE_PAGES: Readonly<Record<string, SitePage>> = {
  [BOOSTER_30_JP]: {
    // G588: "avulso" no nome, como as lojas que o ChatGPT cita, para separar do Kit 6 e do box.
    name: "Booster Avulso Pokémon 30th Celebration (M6a) Japonês",
    description:
      "Booster avulso de Pokémon 30th Celebration (M6a) em japonês, da coleção Celebração de 30 Anos: 1 pacote lacrado com 6 cartas, todas foil, com 1 Energia Básica garantida. A coleção tem 30 tipos de Pikachu foil. Retire na loja em Goiânia ou receba em todo o Brasil.",
    specs: [
      ...PACK_30_JP,
      { key: "CARTAS POR PACOTE", value: "6, todas foil" },
    ],
    links: [{ label: "Kit 6 Boosters Pokémon 30th Celebration (M6a) Japonês", href: `/selado/${KIT_6_30_JP}` }, ...LINKS_30],
  },
};

export function sitePack(slug: string): SitePack | undefined {
  return SITE_PACKS.find((p) => p.slug === slug);
}

/** A ficha da página: a do site primeiro, depois as linhas do catálogo que ela não repete. */
export function siteSpecs(page: SitePage, specs: SealedDetail["specs"]): SealedDetail["specs"] {
  const keys = new Set(page.specs.map((s) => s.key));
  return [...page.specs, ...specs.filter((s) => !keys.has(s.key) && s.key !== "COLECAO")];
}

/** Quantos kits o estoque do produto fecha. Com menos de N unidades, nenhum. */
export function packStock(pack: Pick<SitePack, "units">, stock: number): number {
  return Number.isFinite(stock) && stock > 0 ? Math.floor(stock / pack.units) : 0;
}

/**
 * O kit como um selado, para a busca, a lista de produtos e o JSON-LD: preço = N vezes o
 * do produto (Pix e cartão), estoque em kits, esgotado com menos de N. Sem GTIN nem
 * kits do painel; a promoção do produto não passa para o kit.
 */
export function packAsSealed(pack: SitePack, base: Sealed): Sealed {
  const kits = packStock(pack, base.qty);
  return {
    kind: "sealed",
    slug: pack.slug,
    sku: base.sku,
    game: base.game,
    gameLabel: base.gameLabel,
    name: pack.name,
    format: base.format,
    set: base.set,
    meta: base.meta,
    language: base.language,
    nameLanguage: base.nameLanguage,
    price: base.price * pack.units,
    cardPrice: base.cardPrice === undefined ? undefined : base.cardPrice * pack.units,
    shipsFrom: base.shipsFrom,
    qty: kits,
    imageURL: base.imageURL,
    soldOut: base.soldOut || kits === 0,
    addedAt: base.addedAt,
    alsoNamed: [base.name],
  };
}

/**
 * O catálogo da busca com o que o site acrescenta (G571, G572): cada kit do site logo
 * depois do seu produto, e o nome da página como outro nome do produto. O kit esgotado
 * fica fora, como qualquer selado sem estoque.
 */
export function withSitePages<T extends { sealed: Sealed[] }>(catalog: T): T {
  const sealed: Sealed[] = [];
  for (const s of catalog.sealed) {
    const page = SITE_PAGES[s.slug];
    sealed.push(page ? { ...s, alsoNamed: [...(s.alsoNamed ?? []), page.name] } : s);
    for (const pack of SITE_PACKS.filter((p) => p.base === s.slug)) {
      const kit = packAsSealed(pack, s);
      if (!kit.soldOut) {
        sealed.push(kit);
      }
    }
  }
  return { ...catalog, sealed };
}
