import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G423: os subtítulos do painel usam dois-pontos, e não travessão (textos do
// Designer, design.md E9 e "G423 · subtítulos restantes").
const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");

function description(view) {
  const m = app.match(new RegExp(`\\n  ${view}: \\{\\n    title: "[^"]*",\\n    description:\\s+"([^"]*)"`));
  assert.ok(m, `subtítulo de ${view} não achado`);
  return m[1];
}

test("Despesas e Anúncios sem travessão no subtítulo", () => {
  assert.equal(description("despesas"), "Gastos do negócio: lançamentos do mês e despesas fixas.");
  assert.equal(description("estoque"), "Preço de venda, vitrine do site e Liga: como cada item está anunciado.");
});

test("os 5 subtítulos restantes com dois-pontos, nos textos do Designer", () => {
  assert.equal(description("sealed"), "Produtos selados: tendência de preço e vendas inferidas.");
  assert.equal(
    description("vendas"),
    "O que já vendeu, da mais recente para a mais antiga: receita, custo e lucro de cada item.",
  );
  assert.equal(
    description("importar"),
    "Piso em inglês da Liga contra o anúncio ao vivo da TCGplayer, nos dois sentidos: o que trazer dos EUA e o que mandar para lá.",
  );
  assert.equal(
    description("importarjp"),
    "AR e SAR japonesas da Card Rush contra o piso japonês e português da Liga: o que vale trazer do Japão.",
  );
  assert.equal(description("guialiga"), "Como mexer na loja da LigaMagic no dia a dia: passo a passo, com prints.");
});

test("nenhum subtítulo do pageMeta tem travessão ou meia-risca", () => {
  const start = app.indexOf("const pageMeta");
  const end = app.indexOf("\n};", start);
  assert.ok(start >= 0 && end > start, "pageMeta não achado");
  const block = app.slice(start, end);
  const descriptions = [...block.matchAll(/description:\s+"([^"]*)"/g)].map((m) => m[1]);
  assert.ok(descriptions.length >= 15, `só ${descriptions.length} subtítulos lidos`);
  for (const d of descriptions) {
    assert.doesNotMatch(d, /[—–]/, d);
  }
  assert.doesNotMatch(block, /[—–]/);
});
