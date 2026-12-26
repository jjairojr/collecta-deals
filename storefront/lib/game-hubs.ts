import { GIFT_GUIDE_SLUG } from "@/lib/gift-pickup";
import type { GiftPick } from "@/lib/gift-shelf";
import type { FaqItem } from "@/lib/seo";
import { DESCRIPTION_MAX, firstFit } from "@/lib/titles";

export interface GameHub {
  game: string;
  path: string;
  name: string;
  title: string;
  eyebrow: string;
  lead: string;
  /** G1223 V18-4: o nome no começo da description, quando não é o `name`. */
  metaName?: string;
  about: { title: string; body: string[] }[];
  faq: FaqItem[];
  /** Lote 274: o guia de presente, com link perto do topo do hub. */
  giftGuide?: string;
  /** Lote 275: o bloco de presente com produtos do estoque, no alto do hub (até 24/12). */
  giftShelf?: { title: string; picks: GiftPick[] };
}

export const GAME_HUBS: GameHub[] = [
  {
    game: "pokemon",
    path: "/pokemon-tcg",
    name: "Pokémon TCG",
    title: "Pokémon TCG: cartas Pokémon, selados e avulsas",
    eyebrow: "LOJA DE POKEMON",
    giftGuide: GIFT_GUIDE_SLUG,
    lead: "A Collecta é uma loja de Pokémon TCG com loja física em Goiânia e envio para todo o Brasil.",
    about: [
      {
        title: "O que tem de Pokémon na Collecta",
        body: [
          "Produto selado das coleções atuais em português, distribuídas no Brasil pela Copag: booster box, Coleção Treinador Avançado (ETB), combo de pacotes, blister e boxes de coleção.",
          "Importados para colecionador: caixas e boxes em japonês e linhas em chinês que não saem em português, como os GEM Pack.",
          "Cartas avulsas originais, conferidas uma a uma, com a condição descrita em cada anúncio.",
        ],
      },
      {
        title: "Por onde começar",
        body: [
          "Para presentear ou abrir os primeiros pacotes, um blister ou uma ETB. Para abrir em quantidade, a booster box. Para completar o deck ou a coleção, a carta avulsa.",
        ],
      },
    ],
    faq: [
      {
        q: "Onde comprar cartas Pokémon originais?",
        a: "Em loja especializada que vende só produto oficial. A Collecta vende selados com lacre de fábrica e cartas avulsas conferidas uma a uma, com loja física em Goiânia e envio para todo o Brasil.",
      },
      {
        q: "A Collecta vende Pokémon em português?",
        a: "Sim. As coleções atuais em português, distribuídas pela Copag, além de produtos em inglês, japonês e chinês.",
      },
    ],
  },
  {
    game: "onepiece",
    path: "/one-piece-card-game",
    name: "One Piece Card Game",
    title: "One Piece Card Game: decks, promos e avulsas",
    eyebrow: "LOJA DE ONE PIECE",
    // Os mesmos nomes de "O que vem" (sealed-guide.ts). Sem a Gift Collection (Lead, seq. 9146).
    giftShelf: {
      title: "Presente de One Piece",
      picks: [
        { label: "Booster OP18", match: /^booster one piece op-?18\b/i },
        { label: "Booster box OP18", match: /^booster box one piece op-?18\b/i },
      ],
    },
    lead: "A Collecta vende One Piece Card Game com loja física em Goiânia e envio para todo o Brasil.",
    about: [
      {
        title: "O que tem de One Piece na Collecta",
        body: [
          "Starter decks prontos para jogar, promos japonesas e itens de edição limitada, além de cartas avulsas: líderes, alternate arts e raras das coleções OP, EB e ST.",
          "Cada carta avulsa é conferida uma a uma e tem a condição descrita no anúncio.",
        ],
      },
      {
        title: "Para quem está começando",
        body: [
          "Um starter deck já traz o Líder, as 50 cartas e as 10 cartas DON!!. Depois, o deck melhora com cartas avulsas da mesma cor.",
        ],
      },
    ],
    faq: [
      {
        q: "Onde comprar One Piece Card Game no Brasil?",
        a: "Na Collecta, pelo site com envio para todo o Brasil ou na loja física em Goiânia. Vendemos produto selado oficial e cartas avulsas conferidas.",
      },
      {
        q: "As cartas de One Piece são em que idioma?",
        a: "As avulsas e os starter decks são em inglês, o idioma usado nas mesas no Brasil. Promos e itens Base Shop são japoneses, e o idioma aparece em cada produto.",
      },
    ],
  },
  {
    game: "riftbound",
    path: "/riftbound",
    name: "Riftbound",
    title: "Riftbound TCG: cartas avulsas e selados",
    eyebrow: "LOJA DE RIFTBOUND",
    lead: "A Collecta vende Riftbound, o card game de League of Legends, com loja física em Goiânia e envio para todo o Brasil.",
    metaName: "Riftbound, o TCG de League of Legends,",
    about: [
      {
        title: "O que tem de Riftbound na Collecta",
        body: [
          "Cartas avulsas em inglês das coleções lançadas, incluindo foils e alternate arts, conferidas uma a uma, e produto selado quando há estoque.",
          "Comprar a carta avulsa é o caminho mais barato para fechar um deck a partir de uma lista.",
        ],
      },
    ],
    faq: [
      {
        q: "Onde comprar cartas de Riftbound no Brasil?",
        a: "Na Collecta, pelo site com envio para todo o Brasil ou na loja física em Goiânia. As cartas avulsas ficam separadas por coleção, com o preço de cada uma.",
      },
      {
        q: "O que é Riftbound?",
        a: "É o card game físico de League of Legends, publicado pela Riot Games.",
      },
    ],
  },
];

export function hubFor(game: string): GameHub | undefined {
  return GAME_HUBS.find((h) => h.game === game);
}

/**
 * G1223 V18-4: a description do hub, até 155 e sem preço (G550): "Pokémon TCG na Collecta: 50
 * selados e 420 cartas avulsas em estoque. Loja física em Goiânia, envio para todo o Brasil, Pix
 * ou cartão." Os números vêm do estoque (pré-venda não conta). Acima de 155, sai "Pix ou cartão",
 * "física" e "cartas". Sem nada em estoque, fica o texto de antes.
 */
export function hubDescription(hub: GameHub, boxes: number, cards: number): string {
  const parts = (avulsas: string) =>
    [
      boxes > 0 ? `${boxes} ${boxes === 1 ? "selado" : "selados"}` : "",
      cards > 0 ? `${cards} ${cards === 1 ? avulsas.replace(/s\b/g, "") : avulsas}` : "",
    ]
      .filter(Boolean)
      .join(" e ");
  if (!parts("avulsas")) {
    return `${hub.lead} Pix ou cartão.`;
  }
  const head = `${hub.metaName ?? hub.name} na Collecta:`;
  return firstFit(
    [
      `${head} ${parts("cartas avulsas")} em estoque. Loja física em Goiânia, envio para todo o Brasil, Pix ou cartão.`,
      `${head} ${parts("cartas avulsas")} em estoque. Loja em Goiânia, envio para todo o Brasil.`,
      `${head} ${parts("avulsas")} em estoque. Loja em Goiânia, envio para todo o Brasil.`,
    ],
    DESCRIPTION_MAX,
  );
}
