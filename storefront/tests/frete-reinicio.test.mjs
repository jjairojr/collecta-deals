import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

// G397: cada publicação reinicia o servidor por uns 5 s, e a cotação volta 502/503.
// O site repete uma vez, sozinho, antes de mostrar o erro. Valor e opções não mudam.
const { quoteShipping, QUOTE_RETRY_MS } = await import("../lib/checkout.ts");

const realFetch = globalThis.fetch;
const OK = { services: [{ serviceID: 1, company: "Correios", name: "PAC", priceBRL: 21.5, deliveryDays: 6 }] };
let calls;
const answers = (...list) => {
  calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, body: init.body, at: Date.now() });
    const [status, body] = list[Math.min(calls.length - 1, list.length - 1)];
    return typeof body === "string"
      ? new Response(body, { status, headers: { "Content-Type": "text/html" } })
      : Response.json(body, { status });
  };
};
test.after(() => {
  globalThis.fetch = realFetch;
});
const LINES = [{ sku: "a", qty: 1 }];

test("espera de uns 2 s antes da 2ª tentativa", () => {
  assert.equal(QUOTE_RETRY_MS, 2000);
});

for (const status of [502, 503, 504]) {
  test(`${status} e depois 200: repete uma vez e mostra o frete igual`, async () => {
    answers([status, { error: "backend indisponível" }], [200, OK]);
    const services = await quoteShipping("01310100", LINES, "pix", 30);
    assert.deepEqual(services, OK.services);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].body, calls[1].body);
    assert.ok(calls[1].at - calls[0].at >= 25);
  });
}

test("502 da Railway em HTML e depois 200 também passa", async () => {
  answers([502, "<html>Application failed to respond</html>"], [200, OK]);
  assert.deepEqual(await quoteShipping("01310100", LINES, "card", 1), OK.services);
  assert.equal(calls.length, 2);
});

test("falha nas duas: o erro de hoje, sem 3ª tentativa", async () => {
  answers([502, { error: "backend indisponível" }]);
  await assert.rejects(quoteShipping("01310100", LINES, "pix", 1));
  assert.equal(calls.length, 2);
});

test("200, 400, 409 e 500 não repetem", async () => {
  answers([200, OK]);
  await quoteShipping("01310100", LINES, "pix", 1);
  assert.equal(calls.length, 1);
  for (const [status, body] of [[400, { error: "cep inválido" }], [500, { error: "x" }], [409, { error: "out_of_stock", lines: [{ sku: "a", available: 0 }] }]]) {
    answers([status, body], [200, OK]);
    await assert.rejects(quoteShipping("01310100", LINES, "pix", 1));
    assert.equal(calls.length, 1, String(status));
  }
});
