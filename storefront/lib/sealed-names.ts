// O nome e o title que a loja mostra para alguns selados, no lugar do nome do cadastro. O nome
// não pode ser trocado no painel, porque o estoque é ligado por ele (lib/sealed-language.ts).
// A chave é o endereço do produto, que continua o mesmo: ele ainda vem do nome do cadastro e é
// o id do Merchant Center. O nome novo vale no H1, no carrinho, na busca, no feed e no llms
// (aplicado no fim de loadCatalog, lib/catalog.ts). Só troca quando o nome do cadastro é o de
// `from`: se a loja mudar o nome no painel, vale o novo nome dela.
// tests/g1317-g1318-nome-e-title.test.mjs confere cada linha e o limite de 60 do title.

export interface SealedRename {
  /** O nome do cadastro, sem a etiqueta de idioma (o H1 de hoje). */
  from: string;
  /** O nome na loja. */
  to: string;
  /** O title inteiro, com " | Collecta", até 60 caracteres. */
  title: string;
  /**
   * G1345: o nome curto, só no carrinho, na revisão, no aviso de adicionado e na barra do
   * produto no celular, onde o nome inteiro corta e as ETB ficam iguais. CEO 27/12 aprovou os 6.
   */
  short: string;
}

export const SEALED_RENAME: Record<string, SealedRename> = {
  // G1317: ETB em inglês com o nome da versão em português. "(Inglês)" no nome e no H1, e
  // "Inglês" no title. CEO 26/12 aprovou o sentido; o texto vai no diff ao CEO. Lista do
  // Explorer (explorer.md "Rodada 26/12 G1317 e G1321").
  "pokemon-etb-prismatic-evolution": {
    from: "Coleção Treinador Avançado - Escarlate e Violeta 8.5 - Evoluções Prismáticas",
    to: "Coleção Treinador Avançado - Escarlate e Violeta 8.5 - Evoluções Prismáticas (Inglês)",
    title: "ETB Evoluções Prismáticas Inglês (9 pacotes) | Collecta",
    short: "ETB Evoluções Prismáticas (Inglês)",
  },
  "pokemon-ing-colecao-treinador-avancado-megaevolucao-2-fogo-fantasmagorico-pokemon-center": {
    from: "Coleção Treinador Avançado - Megaevolução 2 - Fogo Fantasmagórico - Pokémon Center",
    to: "Coleção Treinador Avançado - Megaevolução 2 - Fogo Fantasmagórico - Pokémon Center (Inglês)",
    title: "ETB Fogo Fantasmagórico Pokémon Center Inglês | Collecta",
    short: "ETB Fogo Fantasmagórico Pokémon Center (Inglês)",
  },
  "pokemon-ing-colecao-treinador-avancado-megaevolucao-2-5-herois-excelsos-pokemon-center": {
    from: "Coleção Treinador Avançado - Megaevolução 2.5 - Heróis Excelsos - Pokémon Center",
    to: "Coleção Treinador Avançado - Megaevolução 2.5 - Heróis Excelsos - Pokémon Center (Inglês)",
    title: "ETB Heróis Excelsos Pokémon Center Inglês | Collecta",
    short: "ETB Heróis Excelsos Pokémon Center (Inglês)",
  },
  "pokemon-etb-30-anos-ing": {
    from: "Coleção Treinador Avançado - Celebração de 30 Anos",
    to: "Coleção Treinador Avançado - Celebração de 30 Anos (Inglês)",
    title: "ETB Celebração de 30 Anos Inglês (9 pacotes) | Collecta",
    short: "ETB Celebração de 30 Anos (Inglês)",
  },
  "pokemon-etb-30th-pokemon-center": {
    from: "Coleção Treinador Avançado - Celebração de 30 Anos - Pokémon Center",
    to: "Coleção Treinador Avançado - Celebração de 30 Anos - Pokémon Center (Inglês)",
    title: "ETB Celebração de 30 Anos Pokémon Center Inglês | Collecta",
    short: "ETB Celebração de 30 Anos Pokémon Center (Inglês)",
  },
  // G1300 (title) e G1318 (nome e H1): o booster avulso do anúncio do Lote A, com "avulso" e
  // "(1 pacote)" como nas lojas de pacote. CEO 26/12 aprovou o sentido; o texto vai no diff ao
  // CEO. O set oficial M6a está em lib/sealed-guide.ts. O endereço não muda: o link dos
  // anúncios continua o mesmo.
  "pokemon-30th-booster-jp": {
    from: "Booster coleção de 30 Anos Japonês",
    to: "Booster coleção de 30 Anos Japonês avulso (1 pacote)",
    title: "Booster Pokémon 30 Anos Japonês avulso (M6a) | Collecta",
    short: "Booster 30 Anos Japonês avulso (1 pacote)",
  },
};

/** O nome na loja, quando o cadastro ainda tem o nome de `from`. */
export function renamedSealed(slug: string, name: string): string | undefined {
  const r = SEALED_RENAME[slug];
  return r && r.from === name ? r.to : undefined;
}

/** O title fixo do produto, só junto com o nome novo. */
export function renamedSealedTitle(slug: string | undefined, name: string): string | undefined {
  const r = slug ? SEALED_RENAME[slug] : undefined;
  return r && r.to === name ? r.title : undefined;
}

/**
 * G1345: o nome curto da linha do carrinho, da revisão, do aviso e da barra do produto. Vale com
 * o nome da loja (`to`) e com o do cadastro (`from`, linha antiga guardada no carrinho). Com
 * outro nome, ou no kit ("… · Kit 6 un"), fica o nome de sempre.
 */
export function sealedCartName(slug: string | undefined, name: string): string | undefined {
  const r = slug ? SEALED_RENAME[slug] : undefined;
  return r && (r.to === name || r.from === name) ? r.short : undefined;
}
