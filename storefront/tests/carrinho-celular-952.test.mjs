import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G952 (E380): no celular pequeno (320x460) o carrinho com itens só mostrava 14 px do
// item na 1ª tela. Abaixo do sm o topo encolhe; do sm para cima nada muda. O carrinho
// vazio e as outras telas do carrinho ficam como estavam.

const src = readFileSync(new URL("../components/cart/CartView.tsx", import.meta.url), "utf8");
const inicio = src.indexOf("const whatsapp = () =>");
const fim = src.indexOf("{/* Line items */}", inicio);
assert.ok(inicio > 0 && fim > inicio, "achei o topo do carrinho com itens");
const topo = src.slice(inicio, fim);
const classes = (re) => {
  const m = topo.match(re);
  assert.ok(m, String(re));
  return m[1].split(/\s+/);
};

test("o container tem pouco respiro em cima no celular e o mesmo py-9 do sm para cima", () => {
  const c = classes(/<Container narrow className="([^"]+)">/);
  assert.deepEqual(c.filter((k) => /^(sm:)?p[ytb]-/.test(k)).sort(), ["pb-9", "pt-4", "sm:py-9"]);
  assert.ok(!c.includes("py-9"), "py-9 sem sm: voltou para o celular");
});

test("Carrinho e 1 ITEM ficam na mesma linha no celular, e um embaixo do outro do sm para cima", () => {
  assert.match(topo, /<div className="flex items-baseline gap-3 sm:block">\s*<h1 /);
  const h1 = classes(/<h1 className="([^"]+)">\s*Carrinho/);
  assert.ok(h1.includes("text-[28px]"), "h1 com 28 px no celular");
  assert.ok(h1.includes("sm:text-[52px]"), "h1 com 52 px do sm para cima");
  assert.ok(!h1.includes("text-4xl"), "text-4xl voltou para o celular");
  const itens = classes(/<div className="([^"]+)">\s*\{count\} \{count === 1 \? "ITEM" : "ITENS"\}/);
  assert.ok(itens.includes("sm:mt-3"));
  assert.ok(!itens.includes("mt-3"), "mt-3 sem sm: separa as duas no celular");
});

test("a grade dos itens chega mais perto no celular e fica igual do sm para cima", () => {
  const g = classes(/<div className="([^"]*\bgrid\b[^"]*)">\s*$/);
  assert.ok(g.includes("mt-4") && g.includes("sm:mt-7"));
  assert.ok(!g.includes("mt-7"), "mt-7 sem sm: voltou para o celular");
  assert.ok(g.includes("gap-7") && g.includes("lg:grid-cols-[1.4fr_.6fr]") && g.includes("lg:items-start"));
});

test("o carrinho vazio e as outras telas do carrinho não mudam", () => {
  const antes = src.slice(0, inicio);
  const vazios = antes.match(/<Container narrow className="py-9">\s*<h1 className="mb-7 font-display text-4xl font-bold leading-none text-white sm:text-\[52px\]">Carrinho<\/h1>/g) ?? [];
  assert.equal(vazios.length, 2);
});
