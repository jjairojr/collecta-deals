import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 234 (G460): no celular, o preço da 1ª fileira de cartas cabe na 1ª tela. Só abaixo de
// 640 px e só nas listas: início, busca e "Mais cartas" ficam como estão.
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const lista = le("components/singles/SinglesBrowse.tsx");

test("234.1: o topo enxuto vale só nas listas, e a busca fica igual", () => {
  assert.match(lista, /const tight = !searchTerm;/);
  assert.equal(lista.split("max-sm:pt-4").length, 3);
  // Toda classe nova é do celular: nada muda de 640 px para cima.
  for (const extra of lista.match(/\$\{tight[^}]*\? "([^"]+)"/g) ?? []) {
    const classes = extra.match(/"([^"]+)"/)[1].split(" ");
    assert.ok(classes.every((c) => c.startsWith("max-sm:") || c === "scroll-mt-[154px]"), extra);
  }
  // Os toques seguem com 44 px.
  assert.match(lista, /flex min-h-11 shrink-0 items-center gap-2/);
  assert.match(le("components/ui/FilterChip.tsx"), /tight \? "max-sm:px-2\.5" : ""/);
});

test("234.1: \"Relevantes\" é só da lista no celular; o texto da ordem não muda", () => {
  assert.match(lista, /<span className="sm:hidden">Relevantes<\/span>\s*<span className="max-sm:hidden">\{s\.label\}<\/span>/);
  assert.match(le("lib/sort.ts"), /\{ id: "relevancia", label: "Mais relevantes" \}/);
});
