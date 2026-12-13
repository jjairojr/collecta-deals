import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import "./hooks.mjs";

// G538 (lote 167): "Como é o envio dos selados?" tinha duas respostas. A home, o /selado e o
// llms-full usavam o texto fixo, sem a regra do frete grátis; o /selado/[jogo] já usava a do
// servidor. Agora os quatro usam sealedShipping(mínimo do servidor).
const MIN = 300;
process.env.STOREFRONT_API = "https://api.exemplo.test";
globalThis.fetch = async () =>
  new Response(JSON.stringify({ fxRate: 5, count: 0, soldOut: [], kits: [], freeShippingMinBRL: MIN, items: [] }), {
    headers: { "content-type": "application/json" },
  });

const faq = await import("../lib/sealed-faq.ts");
const completo = await import("../app/llms-full.txt/route.ts");
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const PERGUNTA = "Como é o envio dos selados?";

test("a resposta tem a regra do servidor, sem teto, e é a mesma do FAQ geral", () => {
  const envio = faq.sealedShipping(MIN);
  assert.equal(envio.q, PERGUNTA);
  assert.match(envio.a, /^Embalagem reforçada e envio para todo o Brasil com código de rastreio\. Em Goiânia você retira na loja física sem pagar frete\. Tem frete grátis/);
  assert.match(envio.a, /R\$ 300/);
  assert.deepEqual(faq.sealedGeneral(MIN).find((f) => f.q === PERGUNTA), envio);
  // Sem mínimo no servidor, fica o texto sem a regra (nunca um mínimo inventado).
  assert.deepEqual(faq.sealedShipping(0), faq.SEALED_SHIPPING);
});

test("home, /selado e /selado/[jogo] usam a resposta do servidor", () => {
  assert.match(le("app/page.tsx"), /sealedShipping\(freeShippingMinBRL\),\n  SEALED_PAYMENT,/);
  assert.match(le("app/page.tsx"), /homeFaq\(nextEvent, catalog\.freeShippingMinBRL\)/);
  assert.match(le("app/selado/page.tsx"), /<FaqSection items=\{sealedGeneral\(catalog\.freeShippingMinBRL\)\} \/>/);
  assert.match(le("app/selado/[slug]/page.tsx"), /<FaqSection items=\{sealedGeneral\(freeShippingMinBRL\)\} \/>/);
  for (const f of ["app/page.tsx", "app/selado/page.tsx", "app/selado/[slug]/page.tsx", "app/llms-full.txt/route.ts"]) {
    assert.doesNotMatch(le(f), /\bSEALED_SHIPPING\b|\bSEALED_GENERAL\b/, f);
  }
});

test("llms-full traz a mesma resposta", async () => {
  const texto = await (await completo.GET()).text();
  const envio = faq.sealedShipping(MIN);
  assert.ok(texto.includes(`### ${PERGUNTA}\n${envio.a}\n`), "resposta do envio no llms-full");
});
