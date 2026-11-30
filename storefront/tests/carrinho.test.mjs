import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

const { addLine, cartGrows } = await import("../lib/cart-add.ts");
const { singleToCartLine } = await import("../lib/cart-lines.ts");

const carta = (qty, slug = "carta-a") =>
  singleToCartLine({ slug, sku: slug, name: "Carta", set: "Set", number: "1", variant: "", condition: "NM", price: 1000, qty });

// O que o add do carrinho faz a cada toque: responde se cresce e adiciona.
function toques(lines, line, n) {
  let eventos = 0;
  for (let i = 0; i < n; i++) {
    if (cartGrows(lines, line)) eventos++;
    lines = addLine(lines, line);
  }
  return { lines, eventos };
}

test("estoque 1: três toques, um evento e uma unidade", () => {
  const r = toques([], carta(1), 3);
  assert.equal(r.eventos, 1);
  assert.equal(r.lines[0].qty, 1);
});

test("estoque 3: cinco toques, três eventos e três unidades", () => {
  const r = toques([], carta(3), 5);
  assert.equal(r.eventos, 3);
  assert.equal(r.lines[0].qty, 3);
});

test("carrinho que já abriu no limite não conta nenhum toque", () => {
  assert.equal(cartGrows([{ ...carta(2), qty: 2 }], carta(2)), false);
});

test("uma carta no limite não segura outra carta", () => {
  const cheio = [{ ...carta(1), qty: 1 }];
  assert.equal(cartGrows(cheio, carta(1, "carta-b")), true);
  assert.equal(toques(cheio, carta(1, "carta-b"), 2).eventos, 1);
});

test("estoque que caiu abaixo do carrinho não conta, e o carrinho desce", () => {
  const antes = [{ ...carta(5), qty: 4 }];
  assert.equal(cartGrows(antes, carta(2)), false);
  assert.equal(addLine(antes, carta(2))[0].qty, 2);
});

test("estoque zero não conta; estoque que subiu volta a contar", () => {
  assert.equal(cartGrows([], carta(0)), false);
  assert.equal(cartGrows([{ ...carta(1), qty: 1 }], carta(2)), true);
});

test("sem estoque informado não há limite, e a quantidade pedida é cortada no limite", () => {
  const { stock, ...livre } = carta(1);
  assert.equal(toques([], livre, 4).eventos, 4);
  assert.equal(addLine([], carta(3), 9)[0].qty, 3);
  assert.equal(cartGrows([{ ...carta(3), qty: 2 }], carta(3), 9), true);
});

test("adicionar não muda o carrinho recebido", () => {
  const antes = [{ ...carta(3), qty: 1 }];
  addLine(antes, carta(3));
  assert.equal(antes[0].qty, 1);
});
