import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G397 virou G565: cada publicação reinicia o servidor por uns 5 s, e a cotação volta
// 502/503 nesse meio. Quem repete agora é a rota /api/frete, no servidor (lib/backend.ts,
// lista REPETE). O navegador pergunta uma vez só e segue em CALCULANDO FRETE... até a
// resposta final, para não somar tentativas (no máximo 3 no total). Valor e opções não mudam.
const { quoteShipping } = await import("../lib/checkout.ts");

const realFetch = globalThis.fetch;
const OK = { services: [{ serviceID: 1, company: "Correios", name: "PAC", priceBRL: 21.5, deliveryDays: 6 }] };
let calls;
const answers = (...list) => {
  calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, body: init.body });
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

test("frete que responde: uma chamada e o frete igual", async () => {
  answers([200, OK]);
  assert.deepEqual(await quoteShipping("01310100", LINES, "pix"), OK.services);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/api/frete");
});

for (const status of [502, 503, 504]) {
  test(`${status} vindo da rota: o navegador não repete (a rota já repetiu)`, async () => {
    answers([status, { error: "backend indisponível" }], [200, OK]);
    await assert.rejects(quoteShipping("01310100", LINES, "pix"));
    assert.equal(calls.length, 1);
  });
}

test("502 da Railway em HTML: o erro de hoje, uma chamada só", async () => {
  answers([502, "<html>Application failed to respond</html>"], [200, OK]);
  await assert.rejects(quoteShipping("01310100", LINES, "card"));
  assert.equal(calls.length, 1);
});

test("400, 409 e 500 também vão uma vez só", async () => {
  for (const [status, body] of [[400, { error: "cep inválido" }], [500, { error: "x" }], [409, { error: "out_of_stock", lines: [{ sku: "a", available: 0 }] }]]) {
    answers([status, body], [200, OK]);
    await assert.rejects(quoteShipping("01310100", LINES, "pix"));
    assert.equal(calls.length, 1, String(status));
  }
});

test("a rota /api/frete é quem repete, pelo nome frete da lista", () => {
  const route = readFileSync(new URL("../app/api/frete/route.ts", import.meta.url), "utf8");
  assert.match(route, /checkoutFetch\("\/api\/shipping\/quote", \{ method: "POST", body, headers \}, "frete"\)/);
});

test("a tela fica em CALCULANDO FRETE... enquanto espera e mede uma vez por CEP", () => {
  const view = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8");
  assert.match(view, /CALCULANDO FRETE\.\.\./);
  // G966: até 5 s; depois a linha troca para "O frete está demorando." (tests/g966-cotacao-lenta.test.mjs).
  assert.match(view, /setQuoting\(true\);\s*setQuoteError\(false\);\s*setQuoteSlow\(false\);[\s\S]{0,400}?quote\(cepDigits/);
  // Um evento por CEP, no fim, seja frete ou erro: a repetição no servidor não soma eventos.
  const tracks = view.match(/trackShippingQuote\("checkout"/g) ?? [];
  assert.equal(tracks.length, 2);
  const guards = view.match(/if \(quotedCEP\.current !== cepDigits\) \{\s*quotedCEP\.current = cepDigits;\s*trackShippingQuote/g) ?? [];
  assert.equal(guards.length, 2);
});
