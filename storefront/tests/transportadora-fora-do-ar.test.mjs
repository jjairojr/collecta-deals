import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 37: com a transportadora fora do ar, o servidor responde 200 só com retirada e
// juntar e carriersFailed: true. O site trata como falha da cotação, não como CEP sem frete.
const { quoteShipping, CarriersFailed } = await import("../lib/checkout.ts");

const PICKUP = { serviceID: -1, name: "Retirar na loja", company: "Collecta", priceBRL: 0, deliveryDays: 0 };
const JOIN = { serviceID: -2, name: "Junto com outro pedido", company: "Collecta", priceBRL: 0, deliveryDays: 0 };
const PAC = { serviceID: 1, name: "PAC", company: "Correios", priceBRL: 24.9, deliveryDays: 7 };

const responde = (status, body) => {
  globalThis.fetch = async () => ({ ok: status < 400, status, json: async () => body });
};

test("carriersFailed vira erro da cotação", async () => {
  responde(200, { services: [PICKUP, JOIN], carriersFailed: true });
  await assert.rejects(quoteShipping("98000000", [], "pix"), (e) => e instanceof CarriersFailed);
});

test("sem carriersFailed nada muda: lista vazia é CEP sem frete, 502 é erro como hoje", async () => {
  responde(200, { services: [PICKUP, JOIN] });
  assert.deepEqual(await quoteShipping("99000000", [], "pix"), [PICKUP, JOIN]);
  responde(200, { services: [PAC, PICKUP, JOIN] });
  assert.deepEqual(await quoteShipping("01310100", [], "pix"), [PAC, PICKUP, JOIN]);
  responde(502, { error: "shipping_unavailable" });
  await assert.rejects(quoteShipping("98000000", [], "pix"), (e) => !(e instanceof CarriersFailed));
});

test("409 shipping_changed com carriersFailed mostra a tela de tentar de novo", () => {
  const tela = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8");
  const bloco = tela.match(/data\.error === "shipping_changed"[\s\S]*?\} else if/)[0];
  assert.match(bloco, /const failed = data\.carriersFailed === true;/);
  assert.match(bloco, /setQuoteError\(failed\)/);
  assert.match(bloco, /setCarriers\(failed \? \[\] :/);
});
