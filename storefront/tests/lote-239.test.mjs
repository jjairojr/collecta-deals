import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 239 (G742, G744): nas coleções e prateleiras, no celular, o preço do 1º produto cabe na
// 1ª tela. Só abaixo de 640 px, e o HTML segue na ordem de antes.
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("239.1: coleções e prateleiras mostram os produtos antes do texto, sem mudar a ordem do HTML", () => {
  const pagina = le("app/selado/[slug]/[colecao]/page.tsx");
  assert.match(pagina, /<Container className="py-9 max-sm:pt-4">/);
  assert.equal(pagina.split('<div className="max-sm:flex max-sm:flex-col">').length, 3);
  const colecao = pagina.slice(pagina.indexOf("found.collection.summary}</CategoryIntro>"), pagina.indexOf("O que vem em cada produto"));
  const ordem = ["found.collection.summary", "<AlsoInCollection", "stockCount(items", "Em inglês, a coleção", "<SealedGrid"].map((t) => colecao.indexOf(t));
  assert.ok(ordem.every((p, i) => p >= 0 && (i === 0 || p > ordem[i - 1])), ordem.join());
  const prateleira = pagina.slice(pagina.indexOf("found.shelf.summary}</CategoryIntro>"), pagina.indexOf("Preços de ${short} hoje"));
  assert.ok(prateleira.indexOf("Hoje são") > 0 && prateleira.indexOf("Hoje são") < prateleira.indexOf("<SealedGrid"));
  // As 3 caixas de texto descem; a lista e a fila "Também" não.
  assert.equal(pagina.split("max-sm:order-last").length, 4);
  assert.match(pagina, /<\/div>\s*\{also && <AlsoInCollection \{\.\.\.also\} \/>\}\s*<div className="max-sm:order-last">/);
  assert.doesNotMatch(le("components/sealed/AlsoInCollection.tsx"), /max-sm:order/);
});

test("239.1: as duas listas usam o card em linha e carregam já as primeiras fotos", () => {
  const listas = le("app/selado/[slug]/[colecao]/page.tsx").match(/<SealedGrid [^\n]*/g);
  assert.equal(listas.length, 2);
  for (const lista of listas) {
    assert.match(lista, /first=\{FIRST_CARDS\} row \/>$/);
  }
});

test("239.2: os guias usam o card em linha, e os produtos continuam depois do texto do guia", () => {
  const guia = le("app/guia/[slug]/page.tsx");
  assert.match(guia, /<SealedGrid list=\{products\.slice\(0, 8\)\} [^\n]* row \/>/);
  // A lista fica longe do alto: as fotos dela esperam a pessoa chegar.
  assert.doesNotMatch(guia, /first=\{/);
  assert.ok(guia.indexOf("<DocSection") < guia.indexOf("<SealedGrid"));
  assert.doesNotMatch(guia, /max-sm:order/);
});
