import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

// Lote 111 (G353): COMPRAR AGORA, voltar e tocar de novo punha 2 unidades sem aviso.
const { addLine, addedUnits, atLeastLine, ensuredUnits } = await import("../lib/cart-add.ts");
const { singleToCartLine, sealedToCartLine } = await import("../lib/cart-lines.ts");

const carta = (stock, slug = "carta-a") =>
  singleToCartLine({ slug, sku: slug, name: "Carta", set: "Set", number: "1", variant: "", condition: "NM", price: 1000, qty: stock });
const qtd = (lines, slug = "carta-a") => lines.find((l) => l.sku === slug)?.qty;

test("tocar, voltar e tocar: 1 unidade, e o segundo toque não conta add_to_cart", () => {
  const l = carta(5);
  const um = atLeastLine([], l, 1);
  assert.equal(qtd(um), 1);
  assert.equal(ensuredUnits([], l, 1), 1);
  assert.equal(qtd(atLeastLine(um, l, 1)), 1);
  assert.equal(ensuredUnits(um, l, 1), 0);
});

test("carrinho com 1 e escolha 3: fica 3, e entram 2", () => {
  const l = carta(5);
  const um = addLine([], l, 1);
  assert.equal(qtd(atLeastLine(um, l, 3)), 3);
  assert.equal(ensuredUnits(um, l, 3), 2);
});

test("carrinho com 3 e escolha 1: fica 3, nada entra", () => {
  const l = carta(5);
  const tres = addLine([], l, 3);
  assert.equal(qtd(atLeastLine(tres, l, 1)), 3);
  assert.equal(ensuredUnits(tres, l, 1), 0);
});

test("os outros itens do carrinho ficam", () => {
  const outra = carta(4, "carta-b");
  const l = carta(5);
  const antes = addLine(addLine([], outra, 2), l, 1);
  const depois = atLeastLine(antes, l, 2);
  assert.equal(qtd(depois, "carta-b"), 2);
  assert.equal(qtd(depois), 2);
  assert.equal(depois.length, 2);
});

test("estoque no limite: não passa do estoque", () => {
  const l = carta(2);
  assert.equal(qtd(atLeastLine([], l, 5)), 2);
  const dois = addLine([], l, 2);
  assert.equal(qtd(atLeastLine(dois, l, 5)), 2);
  assert.equal(ensuredUnits(dois, l, 5), 0);
  // Esgotado: a linha fica como está, sem entrar nada.
  const esgotada = carta(0);
  assert.equal(ensuredUnits(dois, esgotada, 1), 0);
});

test("ADICIONAR duas vezes continua somando: 2", () => {
  const l = carta(5);
  const um = addLine([], l, 1);
  assert.equal(qtd(addLine(um, l, 1)), 2);
  assert.equal(addedUnits(um, l, 1), 1);
});

test("selado também", () => {
  const box = sealedToCartLine({ slug: "box", sku: "box", kind: "sealed", name: "Box", game: "pokemon", gameLabel: "Pokémon", category: "Booster Box", price: 50000, imageURL: "" }, 3);
  const um = atLeastLine([], box, 1);
  assert.equal(qtd(atLeastLine(um, box, 1), "box"), 1);
});
