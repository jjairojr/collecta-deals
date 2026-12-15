import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 179 (G583, regra do Designer em review/design.md "G582-G584 (13/12 noite)"): o preço do
// 1º card entra na 1ª tela. Em /singles e /selado, o texto da página e a caixa do frete vão para
// depois da grade; na busca de cartas, a grade tem 5 colunas a partir de 1280 px.
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("179.1: em /singles o texto vem depois da grade e da paginação, antes do rodapé", () => {
  const browse = le("components/singles/SinglesBrowse.tsx");
  const grade = browse.indexOf("ref={grid}");
  const paginacao = browse.indexOf('ariaLabel="Próxima página"');
  const texto = browse.indexOf("{shownIntro && <div className=\"mt-9\">{shownIntro}</div>}");
  const rodape = browse.indexOf("{footer}");
  assert.ok(grade > 0 && paginacao > grade, "grade e paginação");
  assert.ok(texto > paginacao, "texto depois da paginação");
  assert.ok(rodape > texto, "rodapé depois do texto");
  // Uma vez só, sem cópia escondida: em cima ficam só título e contagem.
  assert.doesNotMatch(browse.slice(0, grade), /\{shownIntro/);
  assert.doesNotMatch(browse.slice(texto + 60), /\{shownIntro/);
});

test("179.2: 5 colunas a partir de 1280 px só na busca, sem a barra lateral", () => {
  const browse = le("components/singles/SinglesBrowse.tsx");
  assert.match(
    browse,
    /className=\{`grid \$\{tight \? "scroll-mt-\[154px\]" : "scroll-mt-\[166px\]"\} grid-cols-2 gap-4 sm:scroll-mt-\[110px\] sm:grid-cols-3 lg:grid-cols-4 lg:gap-5 \$\{filtersOnTop \? "xl:grid-cols-5" : ""\}`\}/,
  );
  assert.equal(browse.split("xl:grid-cols-5").length, 2);
  // Só a busca de cartas usa a grade sem barra lateral.
  assert.match(le("components/search/Results.tsx"), /filtersOnTop/);
  for (const f of ["app/singles/[jogo]/page.tsx", "app/singles/[jogo]/colecao/[set]/page.tsx", "app/singles/page.tsx"]) {
    assert.doesNotMatch(le(f), /filtersOnTop/, f);
  }
});

test("179.3: em /selado/<jogo> o texto e o frete vêm depois da grade, antes das prateleiras", () => {
  const pagina = le("app/selado/[slug]/page.tsx");
  const lista = pagina.slice(pagina.indexOf("if (gameName) {\n    const { sealed, freeShippingMinBRL }"), pagina.indexOf("const res = await loadSealedDetail(slug);\n  if (!res)"));
  const toggle = lista.indexOf("<KindToggle");
  const grade = lista.indexOf("<SortableSealedGrid");
  const texto = lista.indexOf("<CategoryIntro>");
  const frete = lista.indexOf("<ShippingFacts");
  const prateleiras = lista.indexOf("<SealedShelfLinks");
  assert.ok(toggle > 0 && grade > toggle, "abas e depois a grade");
  assert.ok(texto > grade && frete > texto && prateleiras > frete, "grade, texto, frete, prateleiras");
  assert.equal(lista.split("<CategoryIntro>").length, 2);
  assert.equal(lista.split("<ShippingFacts").length, 2);
  // O texto não muda: só de lugar.
  assert.match(lista, /Só vendemos com lacre\s+original de fábrica, conferido antes do envio\. Pix ou cartão em até 6x\{SEM_JUROS\}/);
});

test("179.4: a página do produto selado (booster 30 Anos JP, Kit 6) não muda", () => {
  const pagina = le("app/selado/[slug]/page.tsx");
  const produto = pagina.slice(pagina.indexOf("const res = await loadSealedDetail(slug);\n  if (!res)"));
  assert.doesNotMatch(produto, /CategoryIntro|ShippingFacts/);
  assert.match(produto, /<SealedDetailView\s+item=\{page \? \{ \.\.\.item, specs: siteSpecs\(page, item\.specs\) \} : item\}\s+freeShippingMinBRL=\{freeShippingMinBRL\}\s+boosterQty=\{boosterQty\}/);
});
