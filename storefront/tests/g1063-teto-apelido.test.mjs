import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

// G1063: "one peace ate 50" liga o teto de preço do jogo, como "one piece ate 50" (#435).
// O apelido do jogo é o mesmo da busca (G1058). Catálogo pequeno, inventado.
const { gameOf } = await import("../lib/search-terms.ts");
const { gameCap } = await import("../lib/game-cap.ts");
const { priceCap, underPrice } = await import("../lib/gift-search.ts");

const cp = (kind, slug, game, name, reais) =>
  ({ kind, slug, game, name, set: "", language: "", number: "", qty: 2, price: Math.round(reais * 100) });
const CAT = {
  singles: [
    cp("single", "op-s1", "onepiece", "Luffy One Piece", 12),
    cp("single", "op-s2", "onepiece", "Zoro One Piece", 80),
    cp("single", "rb-s1", "riftbound", "Jinx Riftbound", 40),
    cp("single", "pk-s1", "pokemon", "Pikachu One Piece", 5),
  ],
  sealed: [
    cp("sealed", "op-bst", "onepiece", "Booster One Piece OP-18", 35),
    cp("sealed", "op-box", "onepiece", "Booster Box One Piece OP-18", 900),
    cp("sealed", "rb-bst", "riftbound", "Booster Riftbound Origins", 30),
    cp("sealed", "pk-bst", "pokemon", "Booster Pokemon", 30),
  ],
  accessories: [cp("accessory", "ac-op", "acessorios", "Sleeve One Piece", 45)],
  soldOut: { singles: [], sealed: [], accessories: [] },
};
const view = (g) =>
  g && {
    cap: g.cap,
    game: g.game,
    fits: g.fits,
    order: g.result.order,
    slugs: [...g.result.sealed, ...g.result.singles, ...g.result.accessories].map((p) => p.slug),
  };

test("G1063.1: o apelido do jogo dá o jogo do termo", () => {
  for (const t of ["one peace ate 50", "One Peace até R$ 50", "ONE PEACE 50 reais", "onepeace ate 50", "booster one peace ate 50"]) {
    assert.equal(gameOf(t), "onepiece", t);
  }
  for (const t of ["rift bound ate 100", "Rift Bound até 100"]) {
    assert.equal(gameOf(t), "riftbound", t);
  }
  // O que já dava o jogo continua igual.
  assert.equal(gameOf("one piece ate 50"), "onepiece");
  assert.equal(gameOf("riftbound ate 100"), "riftbound");
  assert.equal(gameOf("pokemon ate 50"), "pokemon");
});

test("G1063.2: apelido que não é jogo, palavra solta e dois jogos seguem sem jogo", () => {
  for (const t of ["rufy ate 50", "peace ate 50", "ate 50", "pokemon ou one peace ate 50", "one peace ou rift bound ate 50", "sir ate 50", "bb ate 500"]) {
    assert.equal(gameOf(t), undefined, t);
  }
});

test("G1063.3: \"one peace ate 50\" tem o mesmo teto que \"one piece ate 50\"", () => {
  const certo = view(gameCap(CAT, "one piece ate 50"));
  assert.deepEqual(certo, { cap: 50, game: "onepiece", fits: true, order: ["accessory", "sealed", "single"], slugs: ["op-bst", "op-s1", "ac-op"] });
  for (const t of ["one peace ate 50", "One Peace até R$ 50", "onepeace 50 reais"]) {
    assert.deepEqual(view(gameCap(CAT, t)), certo, t);
  }
  // Nada cabe: tudo do jogo, do menor preço, igual ao nome certo.
  assert.equal(gameCap(CAT, "one peace ate 1").fits, false);
  assert.deepEqual(view(gameCap(CAT, "one peace ate 1")), view(gameCap(CAT, "one piece ate 1")));
  // Produto de outro jogo nunca entra, mesmo com "One Piece" no nome.
  assert.ok(!view(gameCap(CAT, "one peace ate 50")).slugs.includes("pk-s1"));
});

test("G1063.4: \"rift bound ate 100\" tem o mesmo teto que \"riftbound ate 100\"", () => {
  const certo = view(gameCap(CAT, "riftbound ate 100"));
  assert.equal(certo.game, "riftbound");
  assert.deepEqual(view(gameCap(CAT, "rift bound ate 100")), certo);
});

test("G1063.5: sem resultado, os selados até o preço ficam só do jogo do apelido", () => {
  const sel = (t) => underPrice(CAT.sealed, priceCap(t), gameOf(t)).map((s) => s.slug);
  assert.deepEqual(sel("one peace ate 50"), ["op-bst"]);
  assert.deepEqual(sel("one peace ate 50"), sel("one piece ate 50"));
  assert.deepEqual(sel("rufy ate 50").sort(), ["op-bst", "pk-bst", "rb-bst"]);
});

test("G1063.6: termo sem preço não passa pelo teto: os termos da tabela da #536 ficam iguais", () => {
  const TABELA = [
    "charizard", "charizarde", "charizardv", "charizardex", "pikachuv", "mewtwo", "mew", "megaev", "megaevol",
    "megaevolucao", "op14", "eb01", "etb", "booster", "sleeve", "deck", "luffy", "zoro", "riftbound", "rift bound",
    "one peace", "rufy",
  ];
  for (const t of TABELA) {
    assert.equal(priceCap(t), undefined, t);
    assert.equal(gameCap(CAT, t), undefined, t);
  }
});
