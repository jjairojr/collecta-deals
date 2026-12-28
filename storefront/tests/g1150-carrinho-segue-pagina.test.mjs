import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

// G1150: o carrinho segue a página (G1134). Um carrinho montado antes da data guarda
// a data de envio; passada a data, a linha sai de "Pré-venda, data de envio a confirmar".
// Preço, quantidade e estoque da linha não mudam. Itens de mentira.

const { savedCart } = await import("../lib/cart-add.ts");
const { sealedToCartLine, kitToCartLine } = await import("../lib/cart-lines.ts");
const { PREORDER_TBD, cartNote, checkoutNote, payNote, preorderLine } = await import("../lib/preorder.ts");

// Um dia longe do relógio: a data de teste tem que valer, não o dia real.
const HOJE = "2030-06-15";
const caixa = {
  kind: "sealed", slug: "caixa-g1150", sku: "sealed|g1150|caixa", name: "Caixa G1150", set: "Coleção", meta: "",
  price: 30000, cardPrice: 33000, qty: 6, imageURL: "https://exemplo.test/caixa.jpg",
};
const kit = { units: 3, sku: "sealed|g1150|caixa#kit3", price: 85000, cardPrice: 93000 };

const linha = (shipsFrom, qty = 2) => ({ ...sealedToCartLine({ ...caixa, shipsFrom }, 6), qty });
const guardado = (...linhas) => JSON.stringify(linhas);

// O que a tela mostra: a linha de pré-venda só sai com data (CartView.tsx e CheckoutView.tsx).
const textoDaLinha = (l) => (l.shipsFrom ? preorderLine({ ...l, shipsFrom: l.shipsFrom }, HOJE) : "");
const avisos = (ls) => [cartNote(ls, HOJE), checkoutNote(ls, HOJE), payNote(ls, HOJE)];

test("G1150.1 data passada: a linha sai de pré-venda, o resto fica igual", () => {
  const antes = linha("2030-06-14");
  const [depois] = savedCart(guardado(antes), HOJE);
  assert.equal(depois.shipsFrom, undefined);
  const { shipsFrom: _data, ...semData } = antes;
  assert.deepEqual(depois, semData);
  assert.equal(textoDaLinha(depois), "");
  assert.deepEqual(avisos([depois]), [null, null, null]);
  assert.notEqual(textoDaLinha(antes), "", "sem a correção a tela mostra a data a confirmar");
  assert.equal(textoDaLinha(antes), PREORDER_TBD);
});

test("G1150.2 data futura e data de hoje seguem em pré-venda", () => {
  const [amanha, hoje] = savedCart(guardado(linha("2030-06-16"), { ...linha(HOJE), sku: "sealed|g1150|outra", slug: "outra" }), HOJE);
  assert.equal(amanha.shipsFrom, "2030-06-16");
  assert.equal(textoDaLinha(amanha), "Pré-venda · envio a partir de 16/06");
  assert.equal(hoje.shipsFrom, HOJE);
  assert.equal(textoDaLinha(hoje), "Pré-venda · envio a partir de 15/06");
  assert.match(checkoutNote([amanha, hoje], HOJE), /a partir de 16\/06/);
});

test("G1150.3 kit com data passada também sai, com preço e quantidade iguais", () => {
  const antes = { ...kitToCartLine({ ...caixa, shipsFrom: "2030-06-01" }, kit, 6), qty: 1 };
  const [depois] = savedCart(guardado(antes), HOJE);
  assert.equal(depois.shipsFrom, undefined);
  assert.deepEqual([depois.sku, depois.price, depois.cardPrice, depois.qty, depois.stock], [antes.sku, antes.price, antes.cardPrice, antes.qty, antes.stock]);
});

test("G1150.4 sem data de teste vale o dia de hoje na loja", () => {
  const [velha, nova] = savedCart(guardado(linha("2020-01-01"), { ...linha("2999-12-31"), sku: "sealed|g1150|nova", slug: "nova" }));
  assert.equal(velha.shipsFrom, undefined);
  assert.equal(nova.shipsFrom, "2999-12-31");
});
