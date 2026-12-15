import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import http from "node:http";

// G643 (lote 197): o evento de erro do frete diz o motivo. Só medição: a tela, os textos e o
// que a cotação devolve são os mesmos.
process.env.NEXT_PUBLIC_GA_ID = "G-TESTE";
const { quoteShipping, quoteErrorReason, isOutOfStock } = await import("../lib/checkout.ts");
const { trackShippingQuote } = await import("../lib/analytics.ts");

const realFetch = globalThis.fetch;
test.after(() => {
  globalThis.fetch = realFetch;
});

const CEP = "01310100";
const LINES = [{ sku: "a", qty: 1 }];
const motivo = async (responde) => {
  globalThis.fetch = responde;
  const err = await quoteShipping(CEP, LINES, "pix").then(
    () => assert.fail("a cotação devia falhar"),
    (e) => e,
  );
  return quoteErrorReason(err);
};
const html = (status) => async () => new Response("<html>erro</html>", { status });
const json = (status, body) => async () => Response.json(body, { status });

test("cada falha da cotação tem o seu motivo", async () => {
  assert.equal(await motivo(async () => { throw new TypeError("Failed to fetch"); }), "sem_rede");
  assert.equal(await motivo(json(400, { error: "cep inválido" })), "http_4xx");
  assert.equal(await motivo(json(502, { error: "backend indisponível" })), "http_5xx");
  assert.equal(await motivo(json(503, { error: "checkout desligado" })), "http_5xx");
  assert.equal(await motivo(html(200)), "nao_json");
  assert.equal(await motivo(json(200, { services: [], carriersFailed: true })), "transportadora");
});

test("página de erro em HTML conta pelo status, não como não-JSON", async () => {
  assert.equal(await motivo(html(502)), "http_5xx");
  assert.equal(await motivo(html(404)), "http_4xx");
});

test("a conexão que cai no meio da resposta é sem_rede", async () => {
  const cai = () => new Response(new ReadableStream({ start: (c) => c.error(new TypeError("network error")) }));
  assert.equal(await motivo(async () => cai()), "sem_rede");
});

// O corpo que falha na leitura com o erro que cada navegador lança (medido pelo QA, 15/12).
const leituraFalha = (err) => async () => ({ ok: true, status: 200, json: () => Promise.reject(err) });

test("Safari: a resposta que não é JSON é nao_json, mesmo com um DOMException no lugar do SyntaxError", async () => {
  const err = new DOMException("The string did not match the expected pattern.", "SyntaxError");
  assert.equal(err instanceof SyntaxError, false);
  assert.equal(await motivo(leituraFalha(err)), "nao_json");
  assert.equal(await motivo(leituraFalha(new TypeError("Load failed"))), "sem_rede");
});

test("internet que cai de verdade no meio da resposta é sem_rede", async () => {
  const servidor = http.createServer((_, res) => {
    res.writeHead(200, { "content-type": "application/json", "content-length": 5000 });
    res.write('{"services":[');
    setTimeout(() => res.destroy(), 50);
  });
  await new Promise((pronto) => servidor.listen(0, "127.0.0.1", pronto));
  try {
    const url = `http://127.0.0.1:${servidor.address().port}/`;
    assert.equal(await motivo(() => realFetch(url)), "sem_rede");
  } finally {
    servidor.close();
  }
});

test("sem estoque continua sendo sem estoque, e um erro de fora da cotação não ganha motivo", async () => {
  globalThis.fetch = json(409, { error: "out_of_stock", lines: [{ sku: "a", available: 0 }] });
  await assert.rejects(quoteShipping(CEP, LINES, "pix"), (e) => isOutOfStock(e) && quoteErrorReason(e) === undefined);
  assert.equal(quoteErrorReason(new TypeError("outro")), undefined);
  assert.equal(quoteErrorReason(undefined), undefined);
});

const evento = (...args) => {
  globalThis.window = { gtag: () => {}, dataLayer: [] };
  trackShippingQuote("checkout", ...args);
  const enviados = Array.from(globalThis.window.dataLayer, (e) => Array.from(e));
  assert.equal(enviados.length, 1);
  assert.deepEqual(enviados[0].slice(0, 2), ["event", "shipping_quote"]);
  return enviados[0][2];
};
const VAZIO = { options: 0, cheapestBRL: 0, free: false };

test("o evento leva reason só no erro; ok e sem frete saem como antes", () => {
  const base = { origin: "checkout", currency: "BRL", value: 0, shipping_options: 0, free_shipping: false, items_value: 59 };
  assert.deepEqual(evento("error", VAZIO, 5900, "sem_rede"), { ...base, quote_status: "error", reason: "sem_rede" });
  assert.deepEqual(evento("error", VAZIO, 5900), { ...base, quote_status: "error" });
  assert.deepEqual(evento("empty", VAZIO, 5900, "sem_rede"), { ...base, quote_status: "empty" });
  assert.deepEqual(evento("ok", { options: 2, cheapestBRL: 19.9, free: false }, 5900), {
    ...base, quote_status: "ok", value: 19.9, shipping_options: 2,
  });
});

test("o checkout passa o motivo só no erro", () => {
  const view = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8");
  assert.match(view, /trackShippingQuote\("checkout", "error", quoteSummary\(\[\]\), itemsCents, quoteErrorReason\(err\)\);/);
  assert.match(view, /trackShippingQuote\("checkout", found\.length > 0 \? "ok" : "empty", quoteSummary\(found\), itemsCents\);/);
});
