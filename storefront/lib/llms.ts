import { christmasClosedNote, newYearClosedNote, openEveryDay, showChristmasClosed } from "@/lib/christmas";
import { gradedGames, scopeToGraded, type Catalog } from "@/lib/catalog";
import { brl } from "@/lib/format";
import { GAME_NAMES, isGameId } from "@/lib/games";
import { MAX_INSTALLMENTS, SEM_JUROS } from "@/lib/payment";
import { preorderNote, storeToday } from "@/lib/preorder";
import { categoryPath, liveCategories } from "@/lib/accessory-guide";
import { GAME_HUBS } from "@/lib/game-hubs";
import { GIFT_GUIDE_SLUG } from "@/lib/gift-pickup";
import { GUIDES, guideNow, guidePath, shelfProducts, type Guide } from "@/lib/guides";
import { collectionPath, liveCollections, liveShelves, shelfPath } from "@/lib/sealed-guide";
import { absoluteURL } from "@/lib/site";
import { sealedShortName } from "@/lib/titles";
import { graderWords } from "@/lib/stock-words";
import { freeShippingRule } from "@/lib/free-shipping";
import { SINGLES_PROMISE } from "@/lib/single-faq";
import { HANDLING_LABEL, STORE, STORE_ADDRESS_LINE, STORE_GAMES, STORE_HOURS_TEXT, STORE_PROFILES } from "@/lib/store";
import type { Accessory, Sealed } from "@/lib/types";

function link(label: string, path: string, note?: string): string {
  return `- [${label}](${absoluteURL(path)})${note ? `: ${note}` : ""}`;
}

function productLine(p: Sealed | Accessory, base: string): string {
  const notes = [
    `${brl(p.price)} no Pix`,
    p.cardPrice !== undefined ? `${brl(p.cardPrice)} no cartão` : "",
    p.language ?? "",
    p.shipsFrom ? preorderNote({ ...p, shipsFrom: p.shipsFrom }) : "",
  ].filter(Boolean);
  // G1301: o selado com o nome curto do title (G1221), e não o nome do cadastro.
  return link(p.kind === "sealed" ? sealedShortName(p) : p.headline ?? p.name, `/${base}/${p.slug}`, notes.join(" · "));
}

/** G1246: no máximo 8 produtos da prateleira do guia de presente, debaixo da linha dele. */
export const GIFT_LLMS_SHOWN = 8;

/**
 * G1246: debaixo do guia de presente, os produtos da prateleira dele, lidos do catálogo na hora
 * (as duas rotas são force-dynamic): link do produto e o preço de hoje no Pix, nada escrito à
 * mão. Sem produto na faixa, nenhuma linha. Os outros guias não levam lista.
 */
function guideProductLines(guide: Guide, sealed: Sealed[], accessories: Accessory[]): string[] {
  if (guide.slug !== GIFT_GUIDE_SLUG || !guide.shelf) {
    return [];
  }
  const base = guide.shelf.kind === "accessory" ? "acessorio" : "selado";
  const seen = new Set<string>();
  return shelfProducts(guide.shelf, sealed, accessories)
    .filter((p) => !seen.has(p.slug) && seen.add(p.slug))
    .slice(0, GIFT_LLMS_SHOWN)
    .map((p) => `  - [${p.headline ?? p.name}](${absoluteURL(`/${base}/${p.slug}`)}): ${brl(p.price)} no Pix`);
}

/** Lines of /llms.txt: the store, its main pages and what is in stock. */
export function llmsLines(catalog: Catalog, today: string = storeToday()): string[] {
  const { sealed, accessories, games, freeShippingMinBRL } = catalog;
  const graded = [...gradedGames(catalog)].filter(isGameId);
  const sealedGames = [...new Set(sealed.map((s) => s.game))].filter(isGameId);
  const newYear = newYearClosedNote(today);
  const lines = [
    "# Collecta TCG",
    "",
    `> Loja de card games (TCG) em ${STORE.city}-${STORE.state} com envio para todo o Brasil: produto selado (booster box, ETB, blister, boxes de coleção e decks), cartas avulsas e acessórios de ${STORE_GAMES}. Só produto oficial, conferido antes do envio.`,
    "",
    "## A loja",
    `- Endereço: ${STORE_ADDRESS_LINE}`,
    `- Horário: ${STORE_HOURS_TEXT}`,
    // Lote 264 (G828): até 25/12, o dia em que a loja fecha.
    ...(showChristmasClosed(today) ? [`- ${christmasClosedNote()}`] : []),
    // G1351: de 26/12 até 01/01, o aviso do Ano-Novo (31/12 e 01/01), como no rodapé e no JSON-LD da /loja.
    ...(newYear ? [`- ${newYear}`] : []),
    `- WhatsApp: ${STORE.phone}`,
    `- Empresa: ${STORE.legalName}, CNPJ ${STORE.cnpj}`,
    `- Pagamento: Pix ou cartão pelo Mercado Pago, no checkout do site; no cartão, em até ${MAX_INSTALLMENTS}x${SEM_JUROS}, sobre o preço no cartão`,
    `- Entrega: para todo o Brasil com código de rastreio, frete calculado pelo CEP no checkout${freeShippingMinBRL > 0 ? `; ${freeShippingRule(freeShippingMinBRL).replace(/^F/, "f").replace(/\.$/, "")}` : ""}; postagem em até ${HANDLING_LABEL}; o prazo de entrega depende do CEP e aparece no checkout; retirada grátis na loja em Goiânia`,
    // G1095: "todos os dias" sai de 26/12 até 01/01 (openEveryDay), quando a loja fecha em 31/12 e 01/01.
    // G1102: e em 25/12, quando a loja não abre.
    // G1352: a frase das páginas de carta avulsa (SINGLES_PROMISE), igual à do site.
    `- Cartas avulsas: ${SINGLES_PROMISE}`,
    `- Torneios: toda semana na loja, com torneios com premiação, torneios gratuitos e encontros 4fun; mesas para jogar${openEveryDay(today) ? " todos os dias" : ""}`,
    `- Perfis: ${STORE_PROFILES.join(", ")}`,
    "",
    "## Páginas principais",
    ...GAME_HUBS.map((h) => link(h.name, h.path, h.lead)),
    link("Produtos selados", "/selado", "todos os selados em estoque, por jogo e coleção"),
    ...sealedGames.map((g) => link(`Selados ${GAME_NAMES[g]}`, `/selado/${g}`)),
    link("Cartinhas Pokémon", "/cartinhas-pokemon", "guia de onde comprar cartinhas Pokémon originais"),
    link("Cartas avulsas", "/singles"),
    `- Busca do site: ${absoluteURL("/buscar?q=")} seguido do nome, do número ou da coleção; acha cartas, selados e acessórios`,
    ...graded.map((g) => {
      const slabs = scopeToGraded(catalog, g).singles;
      return link(
        `Cartas ${GAME_NAMES[g]} graduadas`,
        `/graduadas/${g}`,
        `${slabs.length} ${slabs.length === 1 ? "slab" : "slabs"} ${graderWords(slabs)} com a nota da etiqueta e foto real`,
      );
    }),
    ...games.filter((g) => isGameId(g.id)).map((g) => link(`Cartas avulsas de ${GAME_NAMES[g.id]}`, `/singles/${g.id}`)),
    link("Loja física", "/loja", "endereço, mapa, horário e fotos"),
    link("Torneios", "/torneios", "torneios semanais de card games em Goiânia: com premiação, gratuitos e 4fun"),
    link("Frete e entrega", "/frete"),
    link("Política de devolução", "/politica-de-devolucao"),
    link("Sobre a Collecta", "/sobre"),
    link("Versão completa deste arquivo", "/llms-full.txt", "políticas, perguntas frequentes e coleções de cartas avulsas em texto"),
    "",
    "## Coleções seladas",
    ...liveCollections(sealed).map(({ collection, items }) =>
      link(collection.name, collectionPath(collection), `${items.length} produtos. ${collection.summary}`),
    ),
    "",
    "## Selados por formato e idioma",
    ...liveShelves(sealed).map(({ shelf, items }) =>
      link(shelf.name, shelfPath(shelf), `${items.length} produtos. ${shelf.summary}`),
    ),
    "",
    "## Guias",
    // G1354: de 26/12 em diante, o título do guia sem Natal (guideNow), pela mesma data.
    ...GUIDES.flatMap((g) => [link(guideNow(g, today).title, guidePath(g), g.answer), ...guideProductLines(g, sealed, accessories)]),
    "",
    sealed.some((s) => s.shipsFrom) ? "## Selados em estoque e em pré-venda" : "## Selados em estoque",
    ...sealed.map((s) => productLine(s, "selado")),
  ];
  if (accessories.length > 0) {
    lines.push(
      "",
      "## Acessórios por categoria",
      ...liveCategories(accessories).map(({ category, items }) =>
        link(category.name, categoryPath(category), `${items.length} produtos. ${category.summary}`),
      ),
      "",
      "## Acessórios em estoque",
      ...accessories.map((a) => productLine(a, "acessorio")),
    );
  }
  return lines;
}
