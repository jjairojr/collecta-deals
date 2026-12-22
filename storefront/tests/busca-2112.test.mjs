import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote da busca de 21/12: G935 (vitrine do jogo), G936 (mega evolução), G937 (presente com
// produto), G938 (teto de preço por jogo), G939 (número que não existe), G864 (erros de escrita
// e apelidos) e G838 (nome da coleção em português).
const { searchCatalog } = await import("../lib/search.ts");
const { gameOf, sound, storeOf, tcgAlone, withoutTcg, withAliases, onlyGameWords } = await import("../lib/search-terms.ts");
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
  assert.equal(to("pokemon card game"), "/pokemon-tcg");
  assert.equal(to("one piece card game"), "/one-piece-card-game");
  assert.equal(to("riftbound tcg"), "/riftbound");
  // O mesmo link do rodapé.
  const footer = readFileSync(new URL("../components/chrome/Footer.tsx", import.meta.url), "utf8");
  for (const h of GAME_HUBS) {
    assert.ok(footer.includes(`href="${h.path}"`), h.path);
  }
});

test("G935: tcg sozinho fica na busca, com a escolha do jogo", () => {
  for (const t of ["tcg", "TCG", "card game", "jogo de cartas", "Jogo de Cartas", "trading card game", " tcg "]) {
    assert.equal(storeOf(t, GAME_HUBS), undefined, t);
    assert.equal(tcgAlone(t), true, t);
  }
  for (const t of ["pokemon tcg", "tcg charizard", "booster tcg", "", "tcgplayer", "card", "cartas", "jogo"]) {
    assert.equal(tcgAlone(t), false, t);
  }
});

test("G935: com outra palavra, tcg é neutro e a busca usa o resto", () => {
  assert.equal(withoutTcg("tcg charizard"), "charizard");
  assert.equal(withoutTcg("Booster TCG"), "booster");
  assert.equal(withoutTcg("charizard card game"), "charizard");
  assert.equal(withoutTcg("tcg"), undefined);
  assert.equal(withoutTcg("charizard"), undefined);
  assert.equal(withoutTcg("tcgplayer"), undefined);
  for (const [t, same] of [["tcg charizard", "charizard"], ["booster tcg", "booster"], ["pikachu jogo de cartas", "pikachu"]]) {
    assert.ok(find(same).total > 0, same);
    assert.equal(ids(find(t)), ids(find(same)), t);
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

test("G937: presente com nome é a busca do nome, com o título para presente", () => {
  const charizard = giftProducts(CATALOG, "presente charizard");
  assert.equal(charizard?.term, "charizard");
  assert.equal(charizard.title, "Charizard para presente");
  assert.equal(charizard.pokemon, true);
  // A grade é igual à da busca do nome: a mesma ordem e os mesmos cards.
  assert.equal(ids(charizard.result), ids(find("charizard")));
  assert.equal(giftProducts(CATALOG, "Presentes para Charizard")?.title, "Charizard para presente");
  assert.equal(giftProducts(CATALOG, "presente pra pikachu")?.title, "Pikachu para presente");
  const luffy = giftProducts(CATALOG, "presente de natal para o luffy");
  assert.equal(luffy?.title, "Luffy para presente");
  // O guia é de Pokémon: só aparece com pelo menos 1 produto Pokémon.
  assert.equal(luffy.pokemon, false);
  const xarizard = giftProducts(CATALOG, "presente xarizard");
  assert.equal(xarizard?.title, "Charizard para presente");
  assert.equal(xarizard.result.corrected, undefined);
  for (const t of ["presente charizard", "presente xarizard", "presente de natal para o luffy"]) {
    assert.doesNotMatch(giftProducts(CATALOG, t).title, /natal/i, t);
  }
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
