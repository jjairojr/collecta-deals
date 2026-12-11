import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { carriersOf, hasPac, PAC_SERVICE_ID, quoteSummary, rememberCEP, rememberedCEP, serviceLabel } = await import("../lib/checkout.ts");

const PAC = { serviceID: 1, name: "PAC", company: "Correios", priceBRL: 24.9, deliveryDays: 7 };
const SEDEX = { serviceID: 2, name: "SEDEX", company: "Correios", priceBRL: 39.8, deliveryDays: 3 };
const PICKUP = { serviceID: -1, name: "Retirar na loja", company: "Collecta", priceBRL: 0, deliveryDays: 0 };
const JOIN = { serviceID: -2, name: "Junto com outro pedido", company: "Collecta", priceBRL: 0, deliveryDays: 0 };

test("no carrinho só entram as transportadoras", () => {
  assert.deepEqual(carriersOf([PICKUP, PAC, JOIN, SEDEX]), [PAC, SEDEX]);
  assert.deepEqual(carriersOf([PICKUP, JOIN]), []);
});

test("o frete sai com a transportadora e o serviço", () => {
  assert.equal(serviceLabel("Jadlog", ".Package"), "Jadlog .Package");
  assert.equal(serviceLabel("Correios", "PAC"), "Correios PAC");
  assert.equal(serviceLabel("", "PAC"), "PAC");
  // Nenhuma tela mostra o serviço sozinho.
  for (const f of ["cart/CartShippingEstimate", "checkout/CheckoutView", "checkout/OrderStatusView"]) {
    const tela = readFileSync(new URL(`../components/${f}.tsx`, import.meta.url), "utf8");
    assert.match(tela, /serviceLabel\(/, f);
    assert.doesNotMatch(tela, /(Frete · \$\{|>\s*\{)(o|chosen|order\.shipping)\.(name|serviceName)\}/, f);
  }
});

test("antes de escolher o frete, o total não parece frete grátis", () => {
  const tela = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(tela, /SEM FRETE/);
  assert.equal(tela.match(/SEM O FRETE/g).length, 2);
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

test("cotação sem PAC: o carrinho sabe, e o número do PAC é o do servidor", () => {
  assert.equal(hasPac([SEDEX, PAC]), true);
  assert.equal(hasPac([{ ...PAC, priceBRL: 0, quotedBRL: 24.9 }]), true);
  assert.equal(hasPac([SEDEX]), false); // Goiânia
  assert.equal(hasPac([]), false); // a transportadora não respondeu
  const servidor = readFileSync(new URL("../../internal/shipping/shipping.go", import.meta.url), "utf8");
  assert.equal(Number(servidor.match(/const PACServiceID = (\d+)/)[1]), PAC_SERVICE_ID);
});

test("cotação vazia (a transportadora não respondeu): o carrinho não diz que o CEP não tem PAC", () => {
  const tela = readFileSync(new URL("../components/cart/CartShippingEstimate.tsx", import.meta.url), "utf8");
  const regra = tela.match(/onAnswer\((found\.length[^;]*)\);/)[1];
  const resposta = new Function("found", "hasPac", "lines", `return ${regra}`);
  const lines = [{ sku: "a" }];
  assert.equal(resposta([], hasPac, lines), null);
  assert.deepEqual(resposta([SEDEX], hasPac, lines), { pac: false, lines });
  assert.deepEqual(resposta([PAC, SEDEX], hasPac, lines), { pac: true, lines });
});
