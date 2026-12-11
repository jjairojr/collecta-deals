import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { capText, inCartText } = await import("../lib/cart-notice.ts");
const { MAX_LINE_QTY } = await import("../lib/cart-add.ts");

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

test("aviso do carrinho: a quantidade que há, ou por que nada entrou", () => {
  assert.equal(inCartText(2), "NO CARRINHO: 2");
  assert.equal(capText(1), "Só temos 1, e já está no carrinho.");
  assert.equal(capText(2), "Só temos 2, e já estão no carrinho.");
  assert.equal(capText(MAX_LINE_QTY), "Só temos 99, e já estão no carrinho.");
  // Acima do teto por compra, quem segura é o limite, e não o estoque.
  assert.equal(capText(MAX_LINE_QTY + 1), "O limite é 99 por compra, e já estão no carrinho.");
  assert.equal(capText(undefined), "O limite é 99 por compra, e já estão no carrinho.");
});

test("add_to_cart só sai quando entrou alguma coisa, em todo botão que põe no carrinho", () => {
  for (const file of [
    "components/SingleCard.tsx",
    "components/cart/CartToast.tsx",
    "components/cart/CartKitOffer.tsx",
    "components/home/HeroCarousel.tsx",
    "components/promo/ExitPopup.tsx",
    "components/product/SingleDetailView.tsx",
    "components/product/SealedDetailView.tsx",
  ]) {
    const source = read(file);
    const sends = source.match(/trackAddToCart(From)?\(/g).length;
    const guarded = source.match(/if \((added|add\(.*\)) > 0\) \{\s*trackAddToCart(From)?\(/g) ?? [];
    assert.equal(guarded.length, sends, file);
  }
});

test("o leitor de tela já conhece a região do aviso antes de ele aparecer", () => {
  const toast = read("components/cart/CartToast.tsx");
  assert.equal(toast.match(/role="status"/g).length, 1);
  assert.doesNotMatch(toast, /return null/);
});
