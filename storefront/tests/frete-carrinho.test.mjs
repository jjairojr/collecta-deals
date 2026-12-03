import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

const { carriersOf, quoteSummary, rememberCEP, rememberedCEP } = await import("../lib/checkout.ts");

const PAC = { serviceID: 1, name: "PAC", company: "Correios", priceBRL: 24.9, deliveryDays: 7 };
const SEDEX = { serviceID: 2, name: "SEDEX", company: "Correios", priceBRL: 39.8, deliveryDays: 3 };
const PICKUP = { serviceID: -1, name: "Retirar na loja", company: "Collecta", priceBRL: 0, deliveryDays: 0 };
const JOIN = { serviceID: -2, name: "Junto com outro pedido", company: "Collecta", priceBRL: 0, deliveryDays: 0 };

test("no carrinho só entram as transportadoras", () => {
  assert.deepEqual(carriersOf([PICKUP, PAC, JOIN, SEDEX]), [PAC, SEDEX]);
  assert.deepEqual(carriersOf([PICKUP, JOIN]), []);
});

test("resumo da cotação: mais barato, quantas opções e se tem grátis", () => {
  assert.deepEqual(quoteSummary([PAC, SEDEX]), { options: 2, cheapestBRL: 24.9, free: false });
  assert.deepEqual(quoteSummary([{ ...PAC, priceBRL: 0, quotedBRL: 24.9 }, SEDEX]), { options: 2, cheapestBRL: 0, free: true });
  assert.deepEqual(quoteSummary([]), { options: 0, cheapestBRL: 0, free: false });
});

test("CEP do carrinho segue para o checkout; CEP incompleto não", () => {
  const store = new Map();
  globalThis.sessionStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
  };
  rememberCEP("74120-020");
  assert.equal(rememberedCEP(), "74120020");
  rememberCEP("7412");
  assert.equal(rememberedCEP(), "");
  delete globalThis.sessionStorage;
  assert.equal(rememberedCEP(), "");
});
