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

const { addLine, addedUnits, capLines, isSoldOut, savedCart, stockNotice } = await import("../lib/cart-add.ts");
const { heldSKUs, rememberCartOrder } = await import("../lib/cart-order.ts");
const { isOutOfStock, orderErrorText, quoteShipping } = await import("../lib/checkout.ts");
const { stockFor } = await import("../lib/catalog.ts");

const ler = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const linha = (sku, qty, stock = 9) => ({
  sku, qty, stock, slug: sku, kind: "single", name: `Carta ${sku}`, meta: "", seller: "Collecta Oficial", price: 100,
});
const resumo = (lines) => lines.map((l) => [l.sku, l.qty, l.stock]);

test("um de dois esgotado: a linha fica guardada, marcada, com a quantidade pedida", () => {
  const depois = capLines([linha("a", 2), linha("b", 1)], { a: 0, b: 4 });
  assert.deepEqual(resumo(depois), [["a", 2, 0], ["b", 1, 4]]);
  assert.deepEqual(depois.filter((l) => !isSoldOut(l)).map((l) => l.sku), ["b"]);
});

test("estoque que voltou devolve a linha, até o que há", () => {
  assert.deepEqual(resumo(capLines([linha("a", 3, 0)], { a: 2 })), [["a", 2, 2]]);
});

test("estoque igual devolve o mesmo carrinho, para não cotar o frete de novo", () => {
  const cart = [linha("a", 2), linha("b", 1, 0)];
  assert.equal(capLines(cart, { a: 9, b: 0 }), cart);
  assert.equal(capLines(cart, {}), cart);
});

test("o aviso diz qual item mudou, sem palavra de sistema", () => {
  const cart = [linha("a", 2), linha("b", 3), linha("c", 1)];
  assert.equal(stockNotice(cart, { a: 0, b: 3, c: 1 }), "Carta a esgotou e saiu do total.");
  assert.equal(stockNotice(cart, { a: 0, c: 0 }), "2 itens esgotaram e saíram do total.");
  assert.equal(stockNotice(cart, { b: 1 }), "Só restou 1 de Carta b. Ajustamos a quantidade.");
  assert.equal(stockNotice(cart, { a: 9, b: 9 }), null);
});

test("carrinho salvo abre com o esgotado marcado, e ainda uma linha por item", () => {
  const raw = JSON.stringify([linha("a", 2), linha("a", 1, 0), linha("b", 1)]);
  assert.deepEqual(resumo(savedCart(raw)), [["a", 1, 0], ["b", 1, 9]]);
});

test("pôr de novo um item que tinha esgotado conta do zero", () => {
  const { qty, ...nova } = linha("a", 1, 1);
  const cart = [linha("a", 3, 0)];
  assert.equal(addedUnits(cart, nova), 1);
  assert.deepEqual(resumo(addLine(cart, nova)), [["a", 1, 1]]);
});

test("item sem estoque não entra no carrinho", () => {
  const { qty, ...zerada } = linha("a", 1, 0);
  assert.deepEqual(addLine([], zerada), []);
  assert.equal(addedUnits([], zerada), 0);
});

const loja = {
  items: [{ sku: "caixa", qty: 7 }, { sku: "caixa", qty: 5 }, { sku: "carta", qty: 1 }],
  kits: [{ sku: "caixa|x10", baseSKU: "caixa", units: 10, askBRL: 1 }],
};

test("estoque: soma as unidades do item, e o que saiu da loja vem com 0", () => {
  assert.deepEqual(stockFor([{ sku: "carta", qty: 1 }, { sku: "caixa", qty: 1 }, { sku: "sumiu", qty: 1 }], loja), {
    carta: 1,
    caixa: 12,
    sumiu: 0,
  });
});

test("estoque: kit e unidade dividem as mesmas caixas, na ordem do carrinho", () => {
  assert.deepEqual(stockFor([{ sku: "caixa|x10", qty: 1 }, { sku: "caixa", qty: 5 }], loja), { "caixa|x10": 1, caixa: 2 });
  assert.deepEqual(stockFor([{ sku: "caixa", qty: 5 }, { sku: "caixa|x10", qty: 1 }], loja), { caixa: 12, "caixa|x10": 0 });
});

test("quem volta do pagamento continua com o item: o próprio pedido segura por 2 horas", () => {
  const agora = Date.now;
  try {
    rememberCartOrder("p1", [linha("a", 1)]);
    assert.deepEqual(heldSKUs(), ["a"]);
    Date.now = () => agora() + 2 * 60 * 60 * 1000;
    assert.deepEqual(heldSKUs(), []);
  } finally {
    Date.now = agora;
  }
  guardado.set("collecta.cart-order", JSON.stringify({ id: "antigo", lines: [{ sku: "a", qty: 1 }] }));
  assert.deepEqual(heldSKUs(), [], "pedido guardado antes deste lote não tem hora");
  assert.match(readFileSync(new URL("../../internal/orders/orders.go", import.meta.url), "utf8"), /ReservationTTL = 2 \* time\.Hour/);
});

const responder = (status, body) => {
  globalThis.fetch = async () => Response.json(body, { status });
};

test("cotação: tudo esgotado chega como estoque; o resto, como falha para tentar de novo", async () => {
  responder(409, { error: "out_of_stock", lines: [{ sku: "a", available: 0 }] });
  await assert.rejects(quoteShipping("", [], "pix"), (err) => isOutOfStock(err) && err.stock.a === 0);
  responder(502, { error: "backend indisponível" });
  await assert.rejects(quoteShipping("", [], "pix"), (err) => !isOutOfStock(err));
});

test("recado de sistema do servidor não aparece na tela", () => {
  for (const cru of ["out_of_stock", "item repetido ou sem sku", "unexpected EOF", "checkout desligado", undefined]) {
    assert.equal(orderErrorText(cru), "Não foi possível criar o pedido. Tente de novo em instantes.");
  }
  assert.equal(orderErrorText("cpf inválido"), "Confira o CPF em Seus dados.");
  const tela = ler("components/checkout/CheckoutView.tsx");
  assert.doesNotMatch(tela, /setNotice\(data\.error/);
  assert.doesNotMatch(tela, /\{quoteError\}/);
});

test("total, frete e pedido saem só do que dá para comprar", () => {
  const contexto = ler("lib/cart.tsx");
  assert.match(contexto, /lines: all\.filter\(\(l\) => !isSoldOut\(l\)\), soldOut: all\.filter\(isSoldOut\)/);
  assert.match(contexto, /const total = lines\.reduce/);
  assert.match(contexto, /const count = lines\.reduce/);
  const carrinho = ler("components/cart/CartView.tsx");
  // Com um DESFAZER na tela (lote 119), o carrinho espera ele sumir.
  const soEsgotado = carrinho.search(/lines\.length === 0 && (?:!undoing && )?soldOut\.length > 0/);
  assert.ok(soEsgotado > 0 && soEsgotado < carrinho.indexOf("barra-fixa fixed"), "tudo esgotado: sem barra e sem Resumo");
});

test("com o formulário do cartão aberto, o item reservado não troca a tela", () => {
  const tela = ler("components/checkout/CheckoutView.tsx");
  assert.ok(tela.indexOf("if (cardPay) {") < tela.indexOf("if (lines.length === 0"));
  assert.match(tela, /useStockCheck\(\{ paused: submitting \|\| cardPay !== null/);
});
