import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1349 (design.md "G1349"): com letra 200% o preço desce para baixo do nome, à direita. A quebra é
// do próprio flex (o nome nunca fica com menos de 5rem). Vale para o RESUMO e para a barra de baixo.
const view = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8");
const inicio = view.indexOf("const itemRows =");
const linha = view.slice(inicio, view.indexOf("));", inicio));
const classesDe = (re) => (linha.match(re)?.[1] ?? "").split(" ");

test("G1349: a linha do item quebra, o nome tem 5rem de base e o preço vai à direita", () => {
  assert.ok(inicio > 0 && linha.includes("lineName(l)"));
  assert.match(
    linha,
    /<li key=\{l\.sku\} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">\s*<span className="min-w-0 flex-\[1_1_5rem\]">/,
  );
  const li = classesDe(/<li key=\{l\.sku\} className="([^"]*)"/);
  assert.ok(li.includes("flex-wrap") && !li.includes("gap-3"), li.join(" "));
  // 5rem: 6rem fica sem folga no WebKit a 320, e 7rem já quebra com letra normal.
  const nome = classesDe(/<li key=\{l\.sku\}[^>]*>\s*<span className="([^"]*)"/);
  assert.deepEqual(nome, ["min-w-0", "flex-[1_1_5rem]"]);
  const preco = classesDe(/<span className="([^"]*)">\{brl\(unitPriceFor\(l, payment\) \* l\.qty\)\}<\/span>\s*<\/li>/);
  assert.deepEqual(preco, ["ml-auto", "shrink-0", "font-pixel", "text-[10px]", "text-white"]);
});

test("G1349: o RESUMO e a barra de baixo usam as mesmas linhas, e texto e preço não mudam", () => {
  assert.equal(view.split("{itemRows}").length, 3);
  assert.match(view, /<ul className="mt-4 space-y-2 text-sm">\{itemRows\}<\/ul>/);
  assert.match(view, /<ul className="max-h-\[40vh\] space-y-2 overflow-y-auto text-sm">\s*\{itemRows\}/);
  assert.match(linha, /<span className="break-words text-white">\s*\{l\.qty\}× \{lineName\(l\)\}\s*<\/span>/);
  assert.match(linha, /<span className="block truncate text-xs text-muted">\{l\.meta\}<\/span>/);
  assert.match(linha, /promoLineNote\(promo, l\.sku\)/);
  assert.match(linha, /preorderLine\(\{ \.\.\.l, shipsFrom: l\.shipsFrom \}\)/);
  assert.equal(linha.split("brl(").length, 2, "1 preço só por linha");
});
