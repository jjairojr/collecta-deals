import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

const { addLine, addedUnits, lineCap, MAX_LINE_QTY } = await import("../lib/cart-add.ts");
const { singleToCartLine, sealedToCartLine, kitToCartLine } = await import("../lib/cart-lines.ts");
const cartGrows = (...a) => addedUnits(...a) > 0;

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

const caixa = { slug: "caixa", sku: "caixa", kind: "sealed", name: "Caixa", set: "Set", price: 5000, meta: "" };
const kit5 = { sku: "caixa|x5", units: 5, price: 20000 };

test("quantidade 4 num clique: um evento com 4; o estoque corta para o que entrou", () => {
  const linha = sealedToCartLine(caixa, 6);
  assert.equal(addedUnits([], linha, 4), 4);
  const com4 = addLine([], linha, 4);
  assert.equal(addedUnits(com4, linha, 4), 2);
  const cheio = addLine(com4, linha, 4);
  assert.equal(cheio[0].qty, 6);
  assert.equal(addedUnits(cheio, linha, 4), 0);
});

test("kit: conta kits, não unidades, e o limite é o de kits inteiros", () => {
  const linha = kitToCartLine(caixa, kit5, 12);
  assert.equal(linha.stock, 2);
  assert.equal(addedUnits([], linha, 1), 1);
  const um = addLine([], linha, 1);
  assert.equal(addedUnits(um, linha, 2), 1);
  assert.equal(addedUnits(addLine(um, linha, 2), linha, 1), 0);
});

test("kit e unidade do mesmo produto são linhas separadas", () => {
  const cheio = addLine([], kitToCartLine(caixa, kit5, 5), 1);
  assert.equal(addedUnits(cheio, sealedToCartLine(caixa, 5), 1), 1);
});

test("carta pela lista e pela página é a mesma linha quando os dados batem", () => {
  const cheio = addLine([], carta(2), 2);
  assert.equal(addedUnits(cheio, carta(2), 2), 0);
});

test("estoque que caiu nunca dá quantidade negativa", () => {
  assert.equal(addedUnits([{ ...carta(5), qty: 4 }], carta(2), 3), 0);
});

test("28 boosters entram no carrinho; acima do teto do servidor, para em 99", () => {
  const booster = carta(557);
  assert.equal(addLine([], booster, 28)[0].qty, 28);
  assert.equal(addLine([], booster, 200)[0].qty, MAX_LINE_QTY);
  assert.equal(addedUnits([{ ...booster, qty: 90 }], booster, 20), 9);
  assert.equal(lineCap(5), 5);
  assert.equal(lineCap(undefined), MAX_LINE_QTY);
});

test("o teto do carrinho é o mesmo do servidor", async () => {
  const { readFile } = await import("node:fs/promises");
  const go = await readFile(new URL("../../internal/api/orders.go", import.meta.url), "utf8");
  assert.equal(Number(/maxLineQty\s*=\s*(\d+)/.exec(go)[1]), MAX_LINE_QTY);
});
