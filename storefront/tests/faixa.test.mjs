import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

const { barConflicts, hidesBar, barBootScript, CART_KEY, HIDDEN_ATTR } = await import("../lib/deadline-bar.ts");

const VOL7 = { slug: "pokemon-gem-pack-vol-07", shipsFrom: "2026-12-15" };
const OUTRA = { slug: "pokemon-outra-pre-venda", shipsFrom: "2026-12-15" };
const NATAL = { imageAlt: "Presentes de Natal - peça até 09/12", phrases: [] };
const DEPOIS = { imageAlt: "Presentes de Natal - Pokémon e One Piece originais", phrases: ["Para chegar até 24/12, peça até 09/12"] };

test("só o Vol.7 em pré-venda, e só com faixa que promete chegada", () => {
  assert.deepEqual(barConflicts([VOL7, OUTRA, { slug: "x" }], NATAL), [VOL7.slug]);
  assert.deepEqual(barConflicts([{ slug: VOL7.slug }], NATAL), []);
  // A imagem de 10/12 não promete data; a frase não aparece enquanto há imagem.
  assert.deepEqual(barConflicts([VOL7], DEPOIS), []);
  assert.deepEqual(barConflicts([VOL7], { phrases: ["Para chegar até 24/12, peça até 09/12"] }), [VOL7.slug]);
  assert.deepEqual(barConflicts([VOL7], { phrases: ["Gem Pack Vol.2 e Vol.3: originais e lacrados"] }), []);
});

test("some na página do Vol.7, na /chines e, com ele, no carrinho e no checkout", () => {
  const s = [VOL7.slug];
  assert.equal(hidesBar("/selado/pokemon/chines", [], s), true);
  assert.equal(hidesBar("/selado/pokemon/chines", [], []), false);
  assert.equal(hidesBar("/selado/pokemon-gem-pack-vol-07", [], s), true);
  for (const p of ["/carrinho", "/checkout"]) {
    assert.equal(hidesBar(p, [{ slug: "x" }, VOL7], s), true);
    assert.equal(hidesBar(p, [{ slug: "x" }], s), false);
    assert.equal(hidesBar(p, [VOL7], []), false);
  }
  for (const p of ["/", "/selado", "/selado/pokemon/chines-disponiveis", "/selado/pokemon/gem-pack", "/selado/pokemon-gem-pack-vol-2-booster-box-cn-cn-nm", "/pedido/0000000000000000"]) {
    assert.equal(hidesBar(p, [VOL7], s), false);
  }
});

test("script antes da tela: esconde só no carrinho e no checkout com o Vol.7 salvo, e nunca quebra", async () => {
  const roda = (pathname, salvo, slugs = [VOL7.slug]) => {
    const attrs = [];
    const localStorage = { getItem: (k) => (k === CART_KEY ? salvo : null) };
    new Function("document", "location", "localStorage", barBootScript(slugs))(
      { documentElement: { setAttribute: (a) => attrs.push(a) } }, { pathname }, localStorage);
    return attrs.length === 1 && attrs[0] === HIDDEN_ATTR;
  };
  const com = JSON.stringify([{ slug: "x" }, VOL7]);
  for (const p of ["/carrinho", "/checkout"]) {
    assert.equal(roda(p, com), true);
    assert.equal(roda(p, JSON.stringify([{ slug: "x" }])), false);
    assert.equal(roda(p, com, []), false);
    for (const ruim of [null, "", "{", "{}", "null", "[null]"]) assert.equal(roda(p, ruim), false);
  }
  for (const p of ["/", "/selado", "/pedido/0000000000000000"]) assert.equal(roda(p, com), false);
  // Mesma chave do carrinho e mesmo atributo do CSS.
  const { readFileSync } = await import("node:fs");
  assert.ok(readFileSync(new URL("../lib/cart-storage.ts", import.meta.url), "utf8").includes(`STORAGE_KEY = "${CART_KEY}"`));
  assert.ok(readFileSync(new URL("../app/globals.css", import.meta.url), "utf8").includes(`html[${HIDDEN_ATTR}] [data-faixa]`));
});
