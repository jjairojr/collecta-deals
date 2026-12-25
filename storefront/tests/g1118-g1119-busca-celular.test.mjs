import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("G1118: a linha da carta vai até 2 linhas, com idioma e número inteiros", () => {
  const cartao = le("components/SingleCard.tsx");
  const linha = cartao.match(/<p className="line-clamp-2 text-xs leading-4 text-muted">[\s\S]*?<\/p>/);
  assert.ok(linha, "a linha da coleção e versão usa line-clamp-2");
  const p = linha[0];
  // Idioma e número num pedaço que não quebra, antes da coleção e da versão.
  assert.match(p, /<span className="whitespace-nowrap">\s*\{isJapanese\(item\.variant\)[^\n]*\n\s*\{item\.number\}\s*<\/span>/);
  // A coleção e a versão vêm depois, como texto corrido, com o espaço fixo antes do "·".
  assert.match(p, /\{rest && \(item\.number \? `\\u00a0· \$\{rest\}` : rest\)\}/);
  assert.doesNotMatch(p, /truncate/);
  assert.doesNotMatch(p, /\bflex\b/);
  assert.doesNotMatch(cartao, /min-w-0 truncate/);
});

const browse = le("components/singles/SinglesBrowse.tsx");
const folha = browse.match(/\{sheetOpen && \([\s\S]*?\n {8}\)\}/)?.[0] ?? "";

test("G1119: a folha de filtros tem um X de 44 x 44 antes dos filtros", () => {
  assert.ok(folha, "a folha existe");
  assert.match(browse, /import \{ ChevronDown, SlidersHorizontal, X \} from "lucide-react";/);
  const x = folha.match(/<button\s+ref=\{sheetClose\}[\s\S]*?<\/button>/)?.[0] ?? "";
  assert.match(x, /aria-label="Fechar filtros"/);
  assert.match(x, /onClick=\{\(\) => setSheetOpen\(false\)\}/);
  assert.match(x, /absolute right-3 top-3 grid h-11 w-11 place-items-center/);
  assert.match(x, /<X className="h-5 w-5" \/>/);
  // O X vem antes dos filtros: é o primeiro item do Tab dentro da folha.
  assert.ok(folha.indexOf("ref={sheetClose}") < folha.indexOf("{filters}"));
  // Só a folha ganha o X: a coluna do computador segue sem ele.
  assert.equal(browse.split("<X ").length - 1, 1);
});

test("G1119: LIMPAR FILTROS em texto embaixo do VER, só com filtro marcado", () => {
  const ver = folha.indexOf("VER {filtered.length");
  const limpar = folha.indexOf("LIMPAR FILTROS");
  assert.ok(ver > 0 && limpar > ver, "o LIMPAR vem depois do VER");
  assert.match(
    folha,
    /\{activeFilters > 0 && \(\s*<button\s+type="button"\s+onClick=\{clearFilters\}\s+className="mt-2 min-h-11 w-full font-pixel text-\[10px\] text-brand-soft underline underline-offset-4"\s*>\s*LIMPAR FILTROS\s*<\/button>\s*\)\}/,
  );
  // O LIMPAR da lista vazia continua como era.
  assert.equal(browse.split("LIMPAR FILTROS").length - 1, 2);
  // clearFilters fecha a folha.
  assert.match(browse, /const clearFilters = \(\) => \{\s*setPriceMin\(priceFloor\);\s*setPriceMax\(priceCeil\);\s*setSheetOpen\(false\);/);
});

test("G1119: teclado e foco na folha", () => {
  assert.match(folha, /role="dialog"\s+aria-modal="true"\s+aria-label="Filtros"\s+onKeyDown=\{keepFocusInSheet\}/);
  assert.match(browse, /<button\s+ref=\{sheetTrigger\}\s+type="button"\s+onClick=\{\(\) => setSheetOpen\(true\)\}/);
  // Aberta: foco no X e Esc fecha. Fechada: o foco volta ao FILTROS, sem pular a tela.
  assert.match(browse, /sheetClose\.current\?\.focus\(\{ preventScroll: true \}\)/);
  assert.match(browse, /if \(e\.key === "Escape"\) \{\s*setSheetOpen\(false\);/);
  assert.match(browse, /window\.removeEventListener\("keydown", onKey\)/);
  assert.match(browse, /if \(sheetWasOpen\.current\) \{\s*sheetWasOpen\.current = false;\s*sheetTrigger\.current\?\.focus\(\{ preventScroll: true \}\);/);
  // O Tab dá a volta dentro da folha nos dois sentidos.
  assert.match(browse, /if \(e\.shiftKey && document\.activeElement === first\) \{\s*e\.preventDefault\(\);\s*last\?\.focus\(\);/);
  assert.match(browse, /else if \(!e\.shiftKey && document\.activeElement === last\) \{\s*e\.preventDefault\(\);\s*first\?\.focus\(\);/);
});
