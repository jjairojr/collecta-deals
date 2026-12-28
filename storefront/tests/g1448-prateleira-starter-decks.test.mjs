import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { GUIDES, shelfAction, shelfProducts } = await import("@/lib/guides");
const { MIN_COLLECTION_ITEMS, liveShelves, shelfBySlug, shelfPath } = await import("@/lib/sealed-guide");

// G1448 (QA no ACEITE da G1430, especificação da Designer): o "VER OS STARTER DECKS ›" do guia
// de One Piece ia à busca "starter deck", que não filtra por jogo: um "Starter Deck" de Lorcana
// ou um deck de Pokémon entraria no link do guia de One Piece. Agora há a prateleira
// /selado/onepiece/starter-decks, com o mesmo teste da prateleira do guia, e o link segue o
// número de decks: 2 ou mais, a prateleira; 1, os selados de One Piece; 0, prateleira e link somem.
const read = (name) => JSON.parse(readFileSync(new URL(`./${name}`, import.meta.url), "utf8"));
// Os 66 selados à venda no ar em 28/12 (G1430): 2 decks de One Piece, ST-36 e ST-38.
const SALE = read("g1430-selados-a-venda.json");
const ST36 = "onepiece-one-piece-st-36";
const ST38 = "onepiece-ing-deck-inicial-st-38-baroque-works-en-nm";
// Decks de outros jogos, inventados para o teste.
const OTHERS = [
  { slug: "lorcana-starter-deck-teste", game: "lorcana", name: "Disney Lorcana Starter Deck - Teste", price: 100 },
  { slug: "pokemon-deck-batalha-teste", game: "pokemon", name: "Baralho Batalha de Liga - Deck Teste", price: 100 },
  { slug: "riftbound-champion-deck-teste", game: "riftbound", name: "Champion Deck - Teste", price: 100 },
  { slug: "magic-commander-deck-teste", game: "magic", name: "Commander Deck - Teste", price: 100 },
];

const guide = GUIDES.find((g) => g.slug === "como-comecar-one-piece-card-game");
const shelf = shelfBySlug("onepiece", "starter-decks");

// O que o guia mostra, e o que a página da prateleira mostraria (a lista do resolve()).
function onGuide(sealed) {
  const products = shelfProducts(guide.shelf, sealed, []);
  return { slugs: products.map((p) => p.slug).sort(), action: shelfAction(guide.shelf, products.length) };
}
const onShelfPage = (sealed) => sealed.filter((s) => s.game === "onepiece" && shelf.test(s)).map((s) => s.slug).sort();
const live = (sealed) => liveShelves(sealed, "onepiece").some((s) => s.shelf.slug === "starter-decks");

test("G1448: a prateleira starter-decks de One Piece existe, no molde das outras", () => {
  assert.ok(shelf, "sem prateleira onepiece/starter-decks");
  assert.equal(shelfPath(shelf), "/selado/onepiece/starter-decks");
  assert.equal(shelf.name, "Starter decks de One Piece");
  assert.equal(shelf.title, "Starter decks de One Piece");
  assert.equal(shelf.short, "Starter decks");
  assert.deepEqual(shelf.count, ["starter deck de One Piece", "starter decks de One Piece"]);
  assert.equal(shelf.summary, "Deck pronto para jogar, com Líder, 50 cartas e 10 DON!!. Um deck por jogador.");
  assert.deepEqual(shelf.faq, []);
  assert.ok(!shelf.adOnly);
});

test("G1448: 2 decks à venda, o link vai à prateleira, com os mesmos 2 decks do guia", () => {
  const g = onGuide(SALE);
  assert.deepEqual(g.slugs, [ST36, ST38].sort());
  assert.deepEqual(onShelfPage(SALE), g.slugs);
  assert.deepEqual(g.action, { label: "VER OS STARTER DECKS ›", href: "/selado/onepiece/starter-decks" });
  assert.ok(live(SALE), "a prateleira abre com 2");
});

test("G1448: 1 deck à venda, o link vai aos selados de One Piece, sem 307", () => {
  const sealed = SALE.filter((s) => s.slug !== ST38);
  const g = onGuide(sealed);
  assert.deepEqual(g.slugs, [ST36]);
  assert.ok(g.slugs.length < MIN_COLLECTION_ITEMS);
  assert.deepEqual(g.action, { label: "VER SELADOS DE ONE PIECE ›", href: "/selado/onepiece" });
  // com 1, a página da prateleira redireciona: ela sai das listas e do sitemap
  assert.ok(!live(sealed));
});

test("G1448: 0 deck à venda, a prateleira do guia e a página somem", () => {
  const sealed = SALE.filter((s) => s.slug !== ST38 && s.slug !== ST36);
  assert.deepEqual(onGuide(sealed).slugs, []);
  assert.deepEqual(onShelfPage(sealed), []);
  assert.ok(!live(sealed));
  // a página do guia só desenha a prateleira (e o link) com produto
  const page = readFileSync(new URL("../app/guia/[slug]/page.tsx", import.meta.url), "utf8");
  assert.match(page, /const hasShelf = products\.length > 0;/);
  assert.match(page, /guide\.shelf && hasShelf && \(/);
  assert.match(page, /action=\{shelfAction\(guide\.shelf, products\.length\)\}/);
  // a lista do fim do guia segue com os selados de One Piece
  assert.ok(guide.links.some((l) => l.href === "/selado/onepiece"));
});

test("G1448: deck de outro jogo não entra na prateleira nem no guia de One Piece", () => {
  const sealed = [...SALE, ...OTHERS];
  assert.deepEqual(onGuide(sealed).slugs, [ST36, ST38].sort());
  assert.deepEqual(onShelfPage(sealed), [ST36, ST38].sort());
  const items = liveShelves(sealed, "onepiece").find((s) => s.shelf.slug === "starter-decks").items.map((s) => s.slug);
  assert.deepEqual(items.sort(), [ST36, ST38].sort());
  // só os decks de outros jogos: nada no guia, link nenhum
  assert.deepEqual(onGuide(OTHERS).slugs, []);
  assert.ok(!live(OTHERS));
});

test("G1448: guia e prateleira usam o mesmo teste", () => {
  const sealed = [...SALE, ...OTHERS, { slug: "op-deck-box", game: "onepiece", name: "Playmat e Deck Box One Piece", price: 1 }];
  const op = sealed.filter((s) => s.game === "onepiece");
  assert.deepEqual(op.map((s) => guide.shelf.test(s)), op.map((s) => shelf.test(s)));
  const src = readFileSync(new URL("../lib/guides.ts", import.meta.url), "utf8");
  assert.doesNotMatch(src, /starter-decks-st31-st36/);
  assert.doesNotMatch(src, /\/buscar\?q=starter\+deck/);
});
