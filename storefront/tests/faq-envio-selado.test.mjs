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
  // Lote 167 (G547): a frase única do frete, inteira, depois do texto fixo.
  assert.equal(
    envio.a,
    "Embalagem reforçada e envio para todo o Brasil com código de rastreio. Em Goiânia você retira na loja física sem pagar frete. Frete grátis na opção mais barata em compras a partir de R$\u00a0300 (valor no Pix).",
  );
  assert.doesNotMatch(envio.a, /booster/i);
  assert.deepEqual(faq.sealedGeneral(MIN).find((f) => f.q === PERGUNTA), envio);
  // Sem mínimo no servidor, fica o texto sem a regra (nunca um mínimo inventado).
  assert.deepEqual(faq.sealedShipping(0), faq.SEALED_SHIPPING);
});

test("home, /selado e /selado/[jogo] usam a resposta do servidor", () => {
  assert.match(le("app/page.tsx"), /sealedShipping\(freeShippingMinBRL\),\n  SEALED_PAYMENT,/);
  assert.match(le("app/page.tsx"), /homeFaq\(nextEvent, catalog\.freeShippingMinBRL\)/);
  assert.match(le("app/selado/page.tsx"), /<FaqSection items=\{sealedGeneral\(catalog\.freeShippingMinBRL\)\} \/>/);
  assert.match(le("app/selado/[slug]/page.tsx"), /<FaqSection items=\{sealedGeneral\(freeShippingMinBRL, slug\)\} \/>/);
  for (const f of ["app/page.tsx", "app/selado/page.tsx", "app/selado/[slug]/page.tsx", "app/llms-full.txt/route.ts"]) {
    assert.doesNotMatch(le(f), /\bSEALED_SHIPPING\b|\bSEALED_GENERAL\b/, f);
  }
});

test("llms-full traz a mesma resposta", async () => {
  const texto = await (await completo.GET()).text();
  const envio = faq.sealedShipping(MIN);
  assert.ok(texto.includes(`### ${PERGUNTA}\n${envio.a}\n`), "resposta do envio no llms-full");
});

// Lote 167 (item 10): coleção, prateleira, acessórios, /cartinhas-pokemon e hub do jogo usavam o
// SEALED_SHIPPING cru, sem o frete grátis. Agora todos passam pelo sealedShipping do servidor.
test("as outras páginas com FAQ de envio também usam a resposta do servidor", () => {
  const colecao = le("app/selado/[slug]/[colecao]/page.tsx");
  assert.match(colecao, /collectionFaq\(found\.collection, sorted, found\.freeShippingMinBRL\)/);
  assert.match(colecao, /sealedOriginal\(found\.shelf\.game\), sealedShipping\(found\.freeShippingMinBRL\)\]/);
  assert.match(le("app/acessorios/[categoria]/page.tsx"), /\{ \.\.\.sealedShipping\(freeShippingMinBRL\), q: "Como é o envio\?" \}/);
  assert.match(le("app/cartinhas-pokemon/page.tsx"), /sealedShipping\(freeShippingMinBRL\),\n  \];/);
  assert.match(le("components/hub/GameHubPage.tsx"), /\[\.\.\.hub\.faq, sealedShipping\(freeShippingMinBRL\), SEALED_PAYMENT\]/);
  for (const f of [
    "app/selado/[slug]/[colecao]/page.tsx",
    "app/acessorios/[categoria]/page.tsx",
    "app/cartinhas-pokemon/page.tsx",
    "components/hub/GameHubPage.tsx",
  ]) {
    assert.doesNotMatch(le(f), /\bSEALED_SHIPPING\b/, f);
  }
  // A coleção também leva a regra; sem mínimo, o texto fixo.
  const col = { short: "X", name: "X" };
  assert.deepEqual(faq.collectionFaq(col, [], MIN).at(-1), faq.sealedShipping(MIN));
  assert.deepEqual(faq.collectionFaq(col, []).at(-1), faq.SEALED_SHIPPING);
});

test("o FAQ do produto não fala mais em boosters (G548)", () => {
  assert.equal(faq.sealedShipping.length, 1);
  assert.equal(faq.productFaq.length, 2, "item e coleção; o mínimo tem padrão; sem boosterQty");
  assert.doesNotMatch(le("lib/sealed-faq.ts"), /booster(Qty|DealHeadline)/);
});
