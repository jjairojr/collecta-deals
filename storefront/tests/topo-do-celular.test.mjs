import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ler = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const topo = ler("components/chrome/Header.tsx");
const estilo = ler("app/globals.css");
const celular = estilo.match(/@media \(max-width: 639\.98px\) \{[\s\S]*?\n\}/)[0];

test("no celular só a linha da busca fica presa; no computador, nada prende", () => {
  const header = topo.match(/<header className="([^"]+)"/)[1].split(" ");
  assert.ok(header.includes("topo-fixo"));
  assert.ok(header.includes("max-sm:sticky") && !header.includes("sticky"));
  // 6px de margem, 40px da marca e 3px do espaço de 9px entre as linhas
  assert.ok(header.includes("max-sm:-top-[49px]"));
  assert.match(topo, /max-sm:gap-y-\[9px\] max-sm:pb-\[9px\] max-sm:pt-1\.5/);
  assert.match(topo, /linha-1 [^"]*"\s+aria-label="Collecta — início"/);
  assert.equal(topo.match(/className="linha-1 /g).length, 2);
});

test("o teclado na marca ou na conta traz o topo inteiro de volta", () => {
  assert.match(topo, /max-sm:has-\[\.linha-1:focus-visible\]:top-0/);
});

test("a lupa e o carrinho continuam com nome para o leitor de tela", () => {
  assert.match(topo, /<span className="max-sm:sr-only">BUSCAR<\/span>/);
  assert.match(topo, /<span className="max-sm:sr-only">CARRINHO<\/span>/);
});

test("body não vira caixa de rolagem no celular, e a página para abaixo da linha presa", () => {
  assert.match(celular, /body \{\s+overflow-x: clip;/);
  assert.match(celular, /\.topo-fixo ~ main :is\([^)]*\[id\][^)]*input[^)]*\) \{\s+scroll-margin-top: 77px;/);
  // na página inteira, digitar na busca presa rolaria a página
  assert.doesNotMatch(estilo, /scroll-padding-top:/);
  // travar a rolagem em body soltaria a linha presa
  const filtro = ler("components/singles/SinglesBrowse.tsx");
  assert.match(filtro, /document\.documentElement\.style\.overflow = sheetOpen/);
  assert.doesNotMatch(filtro, /document\.body\.style\.overflow/);
});
