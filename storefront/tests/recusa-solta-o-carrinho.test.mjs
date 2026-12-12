// Lote 123 (G379): depois de uma recusa que não segura mais os itens, o carrinho volta a
// avisar o esgotado quando outra pessoa compra. Com a reserva da página do Mercado Pago
// (held, lote 116), segue sem avisar.
import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const guardado = new Map();
globalThis.localStorage = {
  getItem: (k) => guardado.get(k) ?? null,
  setItem: (k, v) => guardado.set(k, v),
  removeItem: (k) => guardado.delete(k),
};

const { capLines, isSoldOut } = await import("../lib/cart-add.ts");
const { dropOwnShortage, heldSKUs, markCartOrderHeld, rememberCartOrder, takeCartOrder } = await import("../lib/cart-order.ts");

const ler = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const linha = (sku, qty, stock = 1) => ({
  sku, qty, stock, slug: sku, kind: "single", name: `Carta ${sku}`, meta: "", seller: "Collecta Oficial", price: 100,
});

// O que o carrinho faz com a resposta do estoque (lib/cart-stock.ts).
const conferir = (cart, estoque) => {
  const stock = { ...estoque };
  dropOwnShortage(cart, stock);
  return capLines(cart, stock);
};

test("recusa sem reserva e outra pessoa compra: o carrinho avisa o esgotado", () => {
  guardado.clear();
  const cart = [linha("a", 1)];
  rememberCartOrder("p1", cart);
  // Antes da recusa, o estoque 0 é o do próprio pedido: não avisa.
  assert.equal(conferir(cart, { a: 0 }).some(isSoldOut), false);
  markCartOrderHeld("p1", false);
  assert.deepEqual(heldSKUs(), []);
  const depois = conferir(cart, { a: 0 });
  assert.deepEqual(depois.filter(isSoldOut).map((l) => l.sku), ["a"]);
});

test("recusa na página do Mercado Pago (held): segue reservado e não avisa", () => {
  guardado.clear();
  const cart = [linha("a", 1)];
  rememberCartOrder("p1", cart);
  markCartOrderHeld("p1", true);
  assert.deepEqual(heldSKUs(), ["a"]);
  assert.equal(conferir(cart, { a: 0 }).some(isSoldOut), false);
});

test("o cartão volta a segurar: outro envio em análise depois da recusa", () => {
  guardado.clear();
  rememberCartOrder("p1", [linha("a", 1)]);
  markCartOrderHeld("p1", false);
  markCartOrderHeld("p1", true);
  assert.deepEqual(heldSKUs(), ["a"]);
});

test("soltar não esquece os itens: se o próximo cartão passar, eles saem do carrinho", () => {
  guardado.clear();
  rememberCartOrder("p1", [linha("a", 1)]);
  markCartOrderHeld("p1", false);
  assert.deepEqual(takeCartOrder("p1"), [{ sku: "a", qty: 1 }]);
});

test("pedido antigo recusado não solta o pedido novo deste navegador", () => {
  guardado.clear();
  rememberCartOrder("novo", [linha("a", 1)]);
  markCartOrderHeld("antigo", false);
  assert.deepEqual(heldSKUs(), ["a"]);
});

test("pedido novo depois da recusa volta a segurar", () => {
  guardado.clear();
  rememberCartOrder("p1", [linha("a", 1)]);
  markCartOrderHeld("p1", false);
  rememberCartOrder("p2", [linha("a", 1)]);
  assert.deepEqual(heldSKUs(), ["a"]);
});

test("painel do cartão: recusa certa, vendido e cupom soltam; análise e banco seguram", () => {
  const painel = ler("components/checkout/CardPaymentPanel.tsx");
  assert.match(
    painel,
    /if \(\(outcome\.kind === "retry" && outcome\.rejected\) \|\| outcome\.kind === "soldout" \|\| outcome\.kind === "couponGone"\) \{\s*markCartOrderHeld\(orderId, false\);\s*\} else if \(outcome\.kind === "waiting" \|\| outcome\.kind === "challenge" \|\| \(outcome\.kind === "check" && outcome\.sent\)\) \{\s*markCartOrderHeld\(orderId, true\);/,
  );
  // Recusa que não é certa (estoque fora do ar, falha de rede) não mexe na reserva.
  assert.equal((painel.match(/markCartOrderHeld\(/g) ?? []).length, 2);
});

test("página do pedido recusado: solta só com held falso, e não enquanto confirma o cartão", () => {
  const pagina = ler("components/checkout/OrderStatusView.tsx");
  assert.match(
    pagina,
    /if \(order\?\.status === "failed" && !confirming\) \{\s*markCartOrderHeld\(order\.id, order\.held === true\);\s*\}/,
  );
});
