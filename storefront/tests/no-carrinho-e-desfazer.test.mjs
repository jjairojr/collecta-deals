import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 119: quem monta coleção pega várias cartas pela lista e tira algumas no carrinho.
const { putBack } = await import("../lib/cart-undo.ts");
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const linha = (sku, qty = 1) => ({ sku, slug: sku, kind: "single", name: sku, meta: "", seller: "", price: 100, qty });

test("119.1: na lista, a carta que já está no carrinho mostra NO CARRINHO (N) e o toque leva ao carrinho", () => {
  const c = le("components/SingleCard.tsx");
  assert.match(c, /const inCart = lines\.find\(\(l\) => lineKey\(l\) === lineKey\(item\)\)\?\.qty \?\? 0;/);
  // O toque com a carta no carrinho não põe outra unidade.
  // Com o lote 128, o desvio vem antes de conferir o estoque e de pôr no carrinho.
  assert.match(c, /if \(inCart > 0\) \{\s*router\.push\("\/carrinho"\);\s*return;\s*\}\s*setState\("checking"\);/);
  assert.ok(c.indexOf("if (inCart > 0)") < c.indexOf("await stockNow(") && c.indexOf("await stockNow(") < c.indexOf("add(left === null"));
  assert.match(c, /<span>NO CARRINHO<\/span>\s*<span>\(\{inCart\}\)<\/span>/);
  assert.match(c, /`\$\{cardProductName\(item\)\}: \$\{inCart\} no carrinho\. Ver o carrinho`/);
  assert.match(c, /: "\+ ADICIONAR"\}|\(\s*"\+ ADICIONAR"\s*\)/);
});

test("119.2: DESFAZER põe a linha de volta no mesmo lugar, sem somar", () => {
  const a = linha("a"), b = linha("b", 3), c = linha("c");
  assert.deepEqual(putBack([a, c], b, 1).map((l) => [l.sku, l.qty]), [["a", 1], ["b", 3], ["c", 1]]);
  assert.deepEqual(putBack([b, c], a, 0).map((l) => l.sku), ["a", "b", "c"]);
  assert.deepEqual(putBack([a, b], c, 2).map((l) => l.sku), ["a", "b", "c"]);
  // O carrinho mudou no meio: o lugar é o mais perto possível.
  assert.deepEqual(putBack([], b, 1).map((l) => l.sku), ["b"]);
  // Já voltou por outro caminho: nada muda.
  const ja = [a, linha("b", 1), c];
  assert.equal(putBack(ja, b, 1), ja);

  const cart = le("lib/cart.tsx");
  assert.match(cart, /remove: \(line: CartLine\) => \(\) => void;/);
  assert.match(cart, /change\(\(prev\) => putBack\(prev, before\[at\], at\)\)/);
});

test("119.2: no carrinho, o item tirado fica no lugar com DESFAZER por alguns segundos", () => {
  const v = le("components/cart/CartView.tsx");
  assert.match(v, /const UNDO_MS = 6000;/);
  // A linha tirada guarda a altura: a de baixo não sobe para baixo do dedo.
  assert.match(v, /const height = rowEls\.current\.get\(key\)\?\.offsetHeight \?\? 0;/);
  assert.match(v, /style=\{\{ \["--sh" as string\]: "5px", minHeight: t\.height \|\| undefined \}\}/);
  assert.match(v, /Item tirado: <strong className="text-white">\{lineTitle\(t\.line\)\}<\/strong>/);
  assert.match(v, /min-h-11[^"]*"\s*>\s*DESFAZER/);
  assert.match(v, /setTimeout\(\(\) => setTaken\(\(all\) => all\.filter\(\(x\) => x !== t\)\), UNDO_MS\);/);
  // A lista segue a ordem guardada, com a linha tirada no lugar dela.
  assert.match(v, /\{rows\.map\(\(\{ line: l, taken: t \}\) => !l \? \(t && takenRow\(t\)\) : \(/);
  // Tirou o último: o DESFAZER aparece antes do carrinho vazio.
  assert.ok(v.indexOf("if (lines.length === 0 && undoing)") < v.indexOf("if (lines.length === 0) {"));
  // Medição: um remove_from_cart por item tirado e um add_to_cart quando volta.
  assert.equal(v.match(/trackRemoveFromCart\(/g).length, 1);
  assert.match(v, /t\.undo\(\);\s*trackAddToCart\(cartLineItem\(t\.line\)\);/);
});

test("119.3: a lixeira do − tem 44 px no carrinho, e só lá", () => {
  const s = le("components/ui/Stepper.tsx");
  assert.match(s, /const tall = onRemove \? "min-h-11" : "";/);
  assert.equal((s.match(/\$\{tall\}/g) ?? []).length, 2, "o \"−\" e o \"+\" com 44 px");
});

test("119.4: o nome do produto no carrinho vai até 3 linhas no celular e 2 no sm (G1345), sem reticências numa linha só", () => {
  const v = le("components/cart/CartView.tsx");
  assert.match(v, /font-display line-clamp-3 break-words text-lg[^"]*sm:line-clamp-2[^"]*"\s*>\s*\{lineTitle\(l\)\}/);
});

test("119.5: WhatsApp do carrinho e \"Ver endereço e mapa\" com 44 px de toque", () => {
  const v = le("components/cart/CartView.tsx");
  assert.match(v, /className="[^"]*\bmin-h-11\b[^"]*"\s*>\s*ou feche o pedido pelo WhatsApp/);
  const t = le("components/cart/TrustBlock.tsx");
  // Sem inline-flex nem min-h-11 dentro do parágrafo: a linha do horário não pode abrir.
  assert.match(t, /className="relative inline-block py-\[13px\] -my-\[13px\][^"]*">\s*Ver endereço e mapa/);
  assert.doesNotMatch(t, /min-h-11[^"]*">\s*Ver endereço e mapa/);
});

test("119.6: embaixo do carrinho fica só o pagamento seguro, sem a linha do frete pelo CEP", () => {
  const v = le("components/cart/CartView.tsx");
  // G1029: a mesma linha, em letra normal.
  assert.match(v, />Pagamento seguro pelo Mercado Pago<\/p>/);
  assert.doesNotMatch(v, /FRETE CALCULADO PELO SEU CEP/);
});
