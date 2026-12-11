import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

const guardado = new Map();
globalThis.localStorage = {
  getItem: (k) => guardado.get(k) ?? null,
  setItem: (k, v) => guardado.set(k, v),
  removeItem: (k) => guardado.delete(k),
};

const { forgetCartOrder, rememberCartOrder, takeCartOrder, withoutBought } = await import("../lib/cart-order.ts");

const linha = (sku, qty) => ({ sku, qty, slug: sku, kind: "single", name: sku, meta: "", seller: "Collecta Oficial", price: 100 });
const resumo = (lines) => lines.map((l) => [l.sku, l.qty]);
// O que a página do pedido pago faz com o carrinho.
const abrirPago = (id, cart) => resumo(withoutBought(cart, takeCartOrder(id)));

test("compra nova: o carrinho esvazia quando o pedido aparece pago", () => {
  const cart = [linha("a", 2), linha("b", 1)];
  rememberCartOrder("novo", cart);
  assert.deepEqual(abrirPago("novo", cart), []);
});

test("pedido antigo pago, aberto de novo, não mexe no carrinho de outra compra", () => {
  const cart = [linha("a", 2)];
  rememberCartOrder("antigo", cart);
  abrirPago("antigo", cart);
  const outro = [linha("a", 1), linha("c", 3)];
  assert.deepEqual(abrirPago("antigo", outro), [["a", 1], ["c", 3]]);
});

test("pedido que não saiu deste navegador não mexe no carrinho", () => {
  guardado.clear();
  assert.deepEqual(abrirPago("de-outro", [linha("a", 1)]), [["a", 1]]);
});

test("abrir um pedido antigo no meio da compra não gasta a marca da compra nova", () => {
  const cart = [linha("a", 1)];
  rememberCartOrder("novo", cart);
  assert.deepEqual(abrirPago("antigo", cart), [["a", 1]]);
  assert.deepEqual(abrirPago("novo", cart), []);
});

test("o que entrou no carrinho depois do pedido fica", () => {
  rememberCartOrder("novo", [linha("a", 1)]);
  assert.deepEqual(abrirPago("novo", [linha("a", 3), linha("b", 1)]), [["a", 2], ["b", 1]]);
});

test("item tirado do carrinho e posto de novo já não é do pedido", () => {
  rememberCartOrder("novo", [linha("a", 1), linha("b", 1)]);
  forgetCartOrder("a");
  assert.deepEqual(abrirPago("novo", [linha("a", 1), linha("b", 1)]), [["a", 1]]);
  rememberCartOrder("novo", [linha("a", 1)]);
  forgetCartOrder();
  assert.deepEqual(abrirPago("novo", [linha("a", 1)]), [["a", 1]]);
});

test("guardado estragado não quebra a página do pedido", () => {
  for (const raw of ["{", "null", "3", "{}", '{"id":"x"}']) {
    guardado.set("collecta.cart-order", raw);
    assert.deepEqual(abrirPago("x", [linha("a", 1)]), [["a", 1]]);
  }
});
