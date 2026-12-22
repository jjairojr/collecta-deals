import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("G890: só a coleção japonesa de 30 anos tem o set oficial, com a fonte m6a", () => {
  const guide = read("lib/sealed-guide.ts");
  const sets = guide.match(/^\s+set: \{ name: "[^"]+", code: "[^"]+" \},$/gm) ?? [];
  assert.equal(sets.length, 1, "nenhuma outra coleção ganha código");
  const start = guide.indexOf('slug: "30-anos-japao"');
  const entry = guide.slice(start, guide.indexOf("slug:", start + 10));
  assert.ok(entry.includes('set: { name: "30th Celebration", code: "M6a" },'));
  assert.ok(entry.includes("https://www.30th.pokemon-card.com/product/m6a"));
  assert.match(guide, /return set \? `\$\{set\.name\} \(\$\{set\.code\}\)` : undefined;/);
});

test("G890: a linha de baixo do título termina com o set; o título não muda", () => {
  const view = read("components/product/SealedDetailView.tsx");
  assert.ok(view.includes("[...new Set([item.set, item.meta, setLabel].filter(Boolean))].join("));
  assert.match(view, /<h1[\s\S]*?\{item\.name\}\s*<\/h1>/);
  assert.ok(read("app/selado/[slug]/page.tsx").includes("setLabel={setLabelOf(item)}"));
});

test("G890: o JSON-LD ganha alternateName; o name continua o nome gravado", () => {
  const seo = read("lib/seo.ts");
  const start = seo.indexOf("export function sealedProductJsonLd");
  const fn = seo.slice(start, seo.indexOf("\n}\n", start));
  assert.ok(fn.includes("name: item.name,\n    alternateName: setLabelOf(item),"));
});
