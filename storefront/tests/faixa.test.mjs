import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

const { barConflicts, hidesBar } = await import("../lib/deadline-bar.ts");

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
