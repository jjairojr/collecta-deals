import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1443: a cotação responde 200 com as faltas em `lines` quando só parte do carrinho acabou
// (orders.go, G1277). O site corta o carrinho e avisa, como no 409, em vez de mostrar o
// carrinho inteiro com o frete do carrinho menor.
const { isOutOfStock, quoteShipping } = await import("../lib/checkout.ts");

const ler = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const responder = (status, body) => {
  globalThis.fetch = async () => Response.json(body, { status });
};
const PAC = { serviceID: 1, company: "Correios", service: "PAC", priceBRL: 20 };

test("200 com faltas corta o carrinho: chega como estoque, com o que sobrou de cada item", async () => {
  responder(200, { services: [PAC], lines: [{ sku: "a", available: 1 }, { sku: "b", available: 0 }] });
  await assert.rejects(
    quoteShipping("01310100", [], "pix"),
    (err) => isOutOfStock(err) && err.stock.a === 1 && err.stock.b === 0,
  );
});

// O QA viu o `> 1` no lugar do `> 0` passar: com 1 falta só, o carrinho também é cortado.
test("200 com 1 falta só também corta o carrinho", async () => {
  responder(200, { services: [PAC], lines: [{ sku: "a", available: 2 }] });
  await assert.rejects(
    quoteShipping("01310100", [], "pix"),
    (err) => isOutOfStock(err) && err.stock.a === 2 && Object.keys(err.stock).length === 1,
  );
});

test("200 sem faltas não muda: os fretes chegam como antes", async () => {
  responder(200, { services: [PAC] });
  assert.deepEqual(await quoteShipping("01310100", [], "pix"), [PAC]);
  responder(200, { services: [PAC], lines: [] });
  assert.deepEqual(await quoteShipping("01310100", [], "pix"), [PAC]);
});

test("as duas cotações do checkout mostram o aviso de estoque antes de cortar", () => {
  const tela = ler("components/checkout/CheckoutView.tsx");
  const avisos = tela.match(
    /const note = stockNotice\(linesNow\.current, err\.stock\);\s*if \(note\) \{\s*setNotice\(note\);\s*\}\s*(?:\/\/[^\n]*\s*)*const changed = capChanges\(linesNow\.current, err\.stock\);\s*cap\(err\.stock\);/g,
  );
  assert.equal(avisos?.length, 2);
});
