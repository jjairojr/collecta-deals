import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G423: o subtítulo de Despesas e o de Anúncios usam dois-pontos, como os outros
// subtítulos do painel, e não travessão (texto do Designer, design.md E9).
const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");

function description(view) {
  const m = app.match(new RegExp(`\\n  ${view}: \\{\\n    title: "[^"]*",\\n    description: "([^"]*)"`));
  assert.ok(m, `subtítulo de ${view} não achado`);
  return m[1];
}

test("Despesas e Anúncios sem travessão no subtítulo", () => {
  assert.equal(description("despesas"), "Gastos do negócio: lançamentos do mês e despesas fixas.");
  assert.equal(description("estoque"), "Preço de venda, vitrine do site e Liga: como cada item está anunciado.");
});
