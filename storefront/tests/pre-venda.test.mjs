import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

const { storeToday, promisedDate, preorderLine, preorderNote, orderPreorder, stockCount, PREORDER_TBD } = await import("../lib/preorder.ts");
const { productFaq } = await import("../lib/sealed-faq.ts");
const { sealedProductJsonLd } = await import("../lib/seo.ts");

const ONTEM = "2020-01-01";
const FUTURO = "2999-12-31";

test("a data vale até o próprio dia, no horário da loja", () => {
  assert.equal(promisedDate("2026-11-30", "2026-11-29"), "2026-11-30");
  assert.equal(promisedDate("2026-11-30", "2026-11-30"), "2026-11-30");
  assert.equal(promisedDate("2026-11-30", "2026-12-01"), undefined);
  assert.equal(promisedDate(undefined, "2026-12-01"), undefined);
  // 01/12 às 01:30 UTC ainda é 30/11 em Goiânia.
  assert.equal(storeToday(new Date("2026-12-01T01:30:00Z")), "2026-11-30");
  assert.equal(storeToday(new Date("2026-12-01T03:30:00Z")), "2026-12-01");
});

test("linha do carrinho, do checkout e do pedido", () => {
  assert.equal(preorderLine("2026-12-10", "2026-12-01"), "Pré-venda · envio a partir de 10/12");
  assert.equal(preorderLine("2026-11-30", "2026-12-01"), "Pré-venda, data de envio a confirmar");
});

test("pedido inteiro: sem pré-venda, com data, e sem data se um item não tem", () => {
  const hoje = "2026-12-01";
  assert.equal(orderPreorder([{}, {}], hoje), null);
  assert.deepEqual(orderPreorder([{ shipsFrom: "2026-12-10" }, {}, { shipsFrom: "2026-12-05" }], hoje), { date: "2026-12-10" });
  assert.deepEqual(orderPreorder([{ shipsFrom: "2026-12-10" }, { shipsFrom: "2026-11-30" }], hoje), {});
  // Pedido já enviado: guarda a data da venda.
  assert.deepEqual(orderPreorder([{ shipsFrom: "2026-11-06" }], ""), { date: "2026-11-06" });
});

test("pré-venda não conta como em estoque", () => {
  const pronto = { shipsFrom: undefined };
  const pre = { shipsFrom: FUTURO };
  assert.equal(stockCount([pronto, pronto], "produto", "produtos"), "2 produtos em estoque");
  assert.equal(stockCount([pronto, pronto, pre], "produto", "produtos", " de X"), "2 produtos de X em estoque e 1 em pré-venda");
  assert.equal(stockCount([pronto, pre, pre], "produto", "produtos"), "1 produto em estoque e 2 em pré-venda");
  assert.equal(stockCount([pre, pre], "produto", "produtos"), "2 produtos em pré-venda");
});

const selado = (shipsFrom) => ({
  kind: "sealed", slug: "pokemon-x", sku: "x", game: "pokemon", gameLabel: "Pokémon", name: "(CHN) Caixa X", headline: "Caixa X",
  set: "", meta: "Pokémon", price: 35000, qty: 3, badge: "PRE-VENDA", shipsFrom,
});

test("pergunta da página do produto", () => {
  const resposta = (d) => productFaq(selado(d), undefined).find((f) => /pré-venda/.test(f.q)).a;
  assert.match(resposta(FUTURO), /começam em 31\/12/);
  assert.match(resposta(ONTEM), new RegExp(PREORDER_TBD));
  assert.doesNotMatch(resposta(ONTEM), /01\/01/);
});

test("llms: data futura aparece, vencida não", () => {
  assert.equal(preorderNote("2026-12-10", "2026-12-01"), "pré-venda, envio a partir de 10/12");
  assert.equal(preorderNote("2026-11-30", "2026-12-01"), "pré-venda, data de envio a confirmar");
});

test("dados estruturados: PreOrder sempre, availabilityStarts só com data que vale", () => {
  const json = (d) => JSON.stringify(sealedProductJsonLd(selado(d)));
  assert.match(json(FUTURO), /schema.org\/PreOrder/);
  assert.match(json(FUTURO), /"availabilityStarts":"2999-12-31"/);
  assert.match(json(ONTEM), /schema.org\/PreOrder/);
  assert.doesNotMatch(json(ONTEM), /availabilityStarts/);
});
