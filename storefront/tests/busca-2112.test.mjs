import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote da busca de 21/12: G935 (vitrine do jogo), G936 (mega evolução), G937 (presente com
// produto), G938 (teto de preço por jogo), G939 (número que não existe), G864 (erros de escrita
// e apelidos) e G838 (nome da coleção em português).
const { searchCatalog } = await import("../lib/search.ts");
const { gameOf, sound, storeOf, withAliases, onlyGameWords, TCG_ALONE } = await import("../lib/search-terms.ts");
const { underPrice } = await import("../lib/gift-search.ts");
const { giftProducts } = await import("../lib/gift-products.ts");
const { GAME_HUBS } = await import("../lib/game-hubs.ts");

const raw = JSON.parse(readFileSync(new URL("./busca-catalogo.json", import.meta.url), "utf8"));
const CATALOG = {
  singles: raw.singles.map((s) => ({ kind: "single", set: "", language: "", ...s })),
  sealed: raw.sealed.map((s) => ({ kind: "sealed", set: "", ...s })),
  accessories: raw.accessories.map((s) => ({ kind: "accessory", game: "acessorios", set: "", ...s })),
  soldOut: { singles: [], sealed: [], accessories: [] },
};
const find = (term) => searchCatalog(CATALOG, term);
const names = (r) => [...r.sealed, ...r.singles, ...r.accessories].map((p) => p.name);
const ids = (r) => [...r.sealed, ...r.singles, ...r.accessories].map((p) => p.slug).join(",");

test("G935: o jogo com tcg vai para a vitrine do jogo", () => {
  const to = (t) => storeOf(t, GAME_HUBS);
  assert.equal(to("pokemon tcg"), "/pokemon-tcg");
  assert.equal(to("TCG Pokémon"), "/pokemon-tcg");
  assert.equal(to("one piece tcg"), "/one-piece-card-game");
  assert.equal(to("one piece card game"), "/one-piece-card-game");
  assert.equal(to("riftbound tcg"), "/riftbound");
  for (const t of ["tcg", "card game", "jogo de cartas", "Jogo de Cartas", "trading card game"]) {
    assert.equal(to(t), TCG_ALONE, t);
  }
});

test("G935: termo com produto, jogo sem vitrine ou dois jogos fica na busca", () => {
  for (const t of ["pokemon", "one piece", "carta", "cartas", "pokemon charizard", "booster pokemon tcg", "tcg sleeve",
    "lorcana tcg", "pokemon one piece tcg", "charizard tcg", "", "tcgplayer", "card"]) {
    assert.equal(storeOf(t, GAME_HUBS), undefined, t);
  }
});

test("G936: mega evolução com espaço acha o mesmo que megaevolucao", () => {
  const junto = find("megaevolucao");
  assert.ok(junto.total > 0);
  for (const t of ["mega evolução", "Mega Evolucao", "mega evolucao"]) {
    assert.equal(ids(find(t)), ids(junto), t);
  }
});

test("G864: erros de escrita viram o nome certo, com o aviso", () => {
  for (const [t, certo] of [["xarizard", "charizard"], ["esquirtle", "squirtle"], ["lufi", "luffy"]]) {
    const r = find(t);
    assert.ok(r.total > 0, t);
    assert.equal(r.corrected, certo, t);
    assert.ok(names(r).every((n) => new RegExp(certo, "i").test(n)), t);
  }
});

test("G864: o som da palavra junta ch/x, w/u, o final e letra dobrada", () => {
  assert.equal(sound("xarizard"), sound("charizard"));
  assert.equal(sound("esquirtle"), sound("squirtle"));
  assert.equal(sound("pikaxu"), sound("pikachu"));
  assert.equal(sound("mewtu"), sound("mewtwo"));
  assert.equal(sound("zorro"), sound("zoro"));
  assert.equal(sound("lufi"), sound("lufy"));
  assert.notEqual(sound("charizard"), sound("charmander"));
});

test("G864: apelidos de produto e raridade", () => {
  assert.deepEqual(names(find("bb op18")), ["Booster Box One Piece OP18 The Dominance of God"]);
  for (const t of ["triple pack", "tripack", "Triple Pack"]) {
    const r = find(t);
    assert.equal(r.total, 5, t);
    assert.ok(names(r).every((n) => /Blister Triplo/.test(n)), t);
  }
  assert.ok(names(find("baralho pronto")).every((n) => /Baralho Pré Construído|Deck Inicial/.test(n)));
  assert.ok(find("baralho pronto").total > 0);
  assert.ok(find("sir").total > 0);
  assert.ok(find("carta rara").total > 0);
  assert.ok(find("carta holografica").total > 0);
  assert.equal(withAliases("sar"), "special art rare");
  assert.equal(withAliases("carta dourada"), "carta gold");
  assert.equal(withAliases("charizard"), undefined);
});

test("G838: o nome da coleção em português acha as cartas", () => {
  assert.ok(find("rivais predestinados").total > 0);
  assert.ok(names(find("rivais predestinados")).every((n) => !/Charizard/.test(n)));
  assert.deepEqual(names(find("chamas obsidianas")), names(find("obsidiana em chamas")));
  assert.ok(find("chamas obsidianas").total > 0);
});

test("G939: número que não existe mostra o nome, com o aviso do número", () => {
  const r = find("charizard 201");
  assert.ok(r.total > 0);
  assert.deepEqual(r.missingNumber, { number: "201", shown: "charizard" });
  assert.equal(find("luffy 999").missingNumber?.shown, "luffy");
  // Número que existe não ganha aviso.
  for (const t of ["charizard", "mew 151", "199/165"]) {
    assert.equal(find(t).missingNumber, undefined, t);
  }
  // Teto de preço não vira número de carta.
  assert.equal(find("charizard ate 50").missingNumber, undefined);
});

test("G938: o teto de preço respeita o jogo", () => {
  const base = { kind: "sealed", set: "", qty: 1 };
  const sealed = [
    { ...base, slug: "a", game: "pokemon", name: "Booster A", price: 3000 },
    { ...base, slug: "b", game: "onepiece", name: "Booster B", price: 4000 },
    { ...base, slug: "c", game: "onepiece", name: "Booster C", price: 9000 },
  ];
  assert.equal(gameOf("one piece ate 50"), "onepiece");
  assert.equal(gameOf("pokemon ou one piece"), undefined);
  assert.deepEqual(underPrice(sealed, 50, gameOf("one piece ate 50")).map((s) => s.slug), ["b"]);
  assert.deepEqual(underPrice(sealed, 50, gameOf("ate 50")).map((s) => s.slug).sort(), ["a", "b"]);
});

test("G937: presente com nome mostra os produtos junto do guia", () => {
  const charizard = giftProducts(CATALOG, "presente charizard");
  assert.equal(charizard?.term, "charizard");
  assert.ok(charizard.result.total > 0);
  assert.equal(giftProducts(CATALOG, "presente de natal para o luffy")?.term, "luffy");
  assert.equal(giftProducts(CATALOG, "presente xarizard")?.term, "charizard");
  // Só a ocasião, o jogo ou o preço continuam no guia.
  for (const t of ["presente", "natal", "kit de natal", "presente pokemon", "presente pokemon tcg", "presente ate 100", "presente xyzw"]) {
    assert.equal(giftProducts(CATALOG, t), undefined, t);
  }
  assert.equal(giftProducts(CATALOG, "charizard"), undefined);
  assert.equal(onlyGameWords("pokemon tcg"), true);
  assert.equal(onlyGameWords("pokemon charizard"), false);
});

test("sem falso positivo: o que já achava continua igual", () => {
  for (const t of ["charizard", "pikachu", "squirtle", "luffy", "zoro", "mew", "booster", "etb", "sleeve",
    "151", "199/165", "op18", "megaevolucao", "obsidiana", "rivais", "carta", "mega"]) {
    const r = find(t);
    assert.equal(r.missingNumber, undefined, t);
    if (r.total > 0) {
      assert.equal(r.corrected, undefined, t);
    }
  }
  // Palavra comum que não tem no estoque não vira produto.
  for (const t of ["mesa", "cadeira", "sapato", "geladeira", "celular", "bola"]) {
    assert.equal(find(t).total, 0, t);
  }
});
