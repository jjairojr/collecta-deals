import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 114: um cliente desistiu porque não achou como tirar um item do carrinho.
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("carrinho: botão Tirar visível, com 44 px e nome do item, e lixeira no lugar do − com 1 unidade", () => {
  const c = le("components/cart/CartView.tsx");
  assert.doesNotMatch(c, />\s*remover\s*</);
  assert.match(c, /aria-label=\{`Tirar \$\{lineTitle\(l\)\} do carrinho`\}[\s\S]{0,200}min-h-11[\s\S]{0,200}<Trash2[\s\S]{0,80}Tirar/);
  assert.match(c, /onRemove=\{\(\) => take\(l\)\}/);
  // Um evento por item tirado: os dois caminhos passam por take.
  assert.equal(c.match(/trackRemoveFromCart\(/g).length, 1);
});

test("páginas de produto: o − continua parando em 1", () => {
  for (const f of ["components/product/SealedDetailView.tsx", "components/product/SingleDetailView.tsx"]) {
    assert.doesNotMatch(le(f), /<Stepper[^>]*onRemove/, f);
  }
  const s = le("components/ui/Stepper.tsx");
  assert.match(s, /const trash = onRemove !== undefined && value <= min;/);
  assert.match(s, /disabled=\{value <= min && !trash\}/);
});

test("checkout: Editar carrinho junto da lista do resumo", () => {
  assert.match(le("components/checkout/CheckoutView.tsx"), />RESUMO<\/div>[\s\S]{0,200}href="\/carrinho"[\s\S]{0,160}Editar carrinho/);
});
