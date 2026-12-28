import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { GUIDES, shelfProducts } = await import("@/lib/guides");
const { MIN_COLLECTION_ITEMS, collectionBySlug, collectionItems, shelfBySlug } = await import("@/lib/sealed-guide");
const { searchCatalog } = await import("@/lib/search");
const { searchPath } = await import("@/lib/search-path");

// G1430 (Lead, P3): no guia de One Piece, o "VER OS STARTER DECKS ›" abria
// /selado/onepiece/starter-decks-st31-st36. Com menos de MIN_COLLECTION_ITEMS itens à venda, a
// página da coleção redireciona para /selado/onepiece (app/selado/[slug]/[colecao]/page.tsx), e
// no ar em 28/12 só o ST-36 estava à venda: 307. A prateleira do guia ainda mostra o ST-38, que
// não é da coleção. O link passa a ser a busca de starter decks nos selados.
//
// g1430-selados-a-venda.json: os 66 selados à venda no ar em 28/12/2026 às 00h10 (slug, jogo,
// nome e idioma da ficha da página; sem preço). O busca-catalogo.json é mais antigo e ainda tem
// ST-33 a ST-35, então não pega o defeito.
const read = (name) => JSON.parse(readFileSync(new URL(`./${name}`, import.meta.url), "utf8"));
const CATALOGOS = {
  "à venda em 28/12": read("g1430-selados-a-venda.json"),
  "busca-catalogo": read("busca-catalogo.json").sealed,
};

// O que a página /selado/<jogo>/<slug> mostra: a coleção ou a prateleira, como o resolve().
function itemsOf(game, slug, sealed) {
  const collection = collectionBySlug(game, slug);
  if (collection) {
    return collectionItems(collection, sealed);
  }
  const shelf = shelfBySlug(game, slug);
  return shelf ? sealed.filter((s) => s.game === game && shelf.test(s)) : undefined;
}

test("G1430: todo link de prateleira de guia para coleção de selado abre, com MIN_COLLECTION_ITEMS itens", () => {
  const checked = [];
  for (const guide of GUIDES) {
    const m = guide.shelf?.href.match(/^\/selado\/([^/?#]+)\/([^/?#]+)$/);
    if (!m) {
      continue;
    }
    const [, game, slug] = m;
    for (const [name, sealed] of Object.entries(CATALOGOS)) {
      const items = itemsOf(game, slug, sealed);
      assert.ok(items, `${guide.slug}: ${guide.shelf.href} não é coleção nem prateleira (404)`);
      assert.ok(
        items.length >= MIN_COLLECTION_ITEMS,
        `${guide.slug}: ${guide.shelf.href} tem ${items.length} à venda (${name}) e redireciona`,
      );
    }
    checked.push(guide.shelf.href);
  }
  // Os 7 guias de hoje com link para coleção ou prateleira: o teste não pode passar vazio.
  assert.ok(checked.length >= 7, checked.join(", "));
});

test("G1430: o guia de One Piece leva à busca de starter decks, com o mesmo rótulo", () => {
  const guide = GUIDES.find((g) => g.slug === "como-comecar-one-piece-card-game");
  assert.equal(guide.shelf.href, "/buscar?q=starter+deck&tipo=selados");
  assert.equal(guide.shelf.href, searchPath("starter deck", { tipo: "selados" }));
  assert.equal(guide.shelf.hrefLabel, "VER OS STARTER DECKS ›");
  assert.doesNotMatch(readFileSync(new URL("../lib/guides.ts", import.meta.url), "utf8"), /href: "\/selado\/onepiece\/starter-decks-st31-st36"/);
});

test("G1430: a busca do link traz todo deck que a prateleira do guia mostra", () => {
  const guide = GUIDES.find((g) => g.slug === "como-comecar-one-piece-card-game");
  const sealed = CATALOGOS["à venda em 28/12"];
  const shelf = shelfProducts(guide.shelf, sealed, []).map((s) => s.slug);
  assert.deepEqual(shelf.sort(), [
    "onepiece-one-piece-st-36",
    "onepiece-ing-deck-inicial-st-38-baroque-works-en-nm",
  ].sort());
  const empty = { singles: [], sealed: [], accessories: [] };
  const found = searchCatalog({ sealed, singles: [], accessories: [], soldOut: empty }, "starter deck").sealed.map((s) => s.slug);
  for (const slug of shelf) {
    assert.ok(found.includes(slug), `${slug} não sai na busca "starter deck"`);
  }
  // A coleção antiga tem só 1 dos 2 decks: era o 307.
  assert.equal(itemsOf("onepiece", "starter-decks-st31-st36", sealed).length, 1);
});
