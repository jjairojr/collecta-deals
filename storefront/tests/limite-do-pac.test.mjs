import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import "./hooks.mjs";

const MIN = 600;
const LIMITE = 440000; // R$ 4.400,00 no Pix

// O mesmo catálogo serve o feed e os textos: carta, selado com kit e acessório em volta do mínimo e do limite.
const produto = (id, kind, askBRL, extra = {}) => ({
  sku: id, slug: id, game: kind === "accessory" ? "" : "pokemon", gameLabel: kind === "accessory" ? "" : "Pokémon", kind,
  number: kind ? "" : "4/102", name: id, set: !kind ? "Base Set" : "SEALED", qty: 5,
  imageURL: `https://exemplo.test/${id}.jpg`, askBRL, askUSD: 0, cardBRL: askBRL * 1.1, ...extra,
});
const PRECOS = { "carta-barata": 50, "carta-no-minimo": 600, "carta-no-limite": 4400, "carta-um-centavo-acima": 4400.01, "carta-cara": 9000 };
const itens = [
  ...Object.entries(PRECOS).map(([id, p]) => produto(id, "", p)),
  produto("selado-no-limite", "sealed", 4400), produto("case-radiance", "sealed", 4389.9), produto("selado-caro", "sealed", 5000),
  produto("acessorio-medio", "accessory", 700),
];
process.env.STOREFRONT_API = "https://api.exemplo.test";
globalThis.fetch = async () =>
  new Response(JSON.stringify({ fxRate: 5, count: itens.length, soldOut: [], kits: [], freeShippingMinBRL: MIN, items: itens }), {
    headers: { "content-type": "application/json" },
  });

const regra = await import("../lib/free-shipping.ts");
const { shippingDetails, sealedProductJsonLd } = await import("../lib/seo.ts");
const { buildFeed } = await import("../lib/feed.ts");
const google = await import("../app/feed/google.xml/route.ts");
const robos = await import("../app/llms.txt/route.ts");
const robosCompleto = await import("../app/llms-full.txt/route.ts");
const meta = await import("../app/feed/meta.csv/route.ts");

const GRATIS = ["acessorio-medio", "carta-no-limite", "carta-no-minimo", "case-radiance", "selado-no-limite"];

test("a regra: do mínimo até R$ 4.400,00, e um centavo acima já não vale", () => {
  const vale = (cents, min = MIN) => regra.shipsFreeByPac(min, cents);
  assert.deepEqual([59999, 60000, LIMITE, LIMITE + 1, 900000].map((c) => vale(c)), [false, true, true, false, false]);
  assert.equal(vale(LIMITE, 0), false); // sem frete grátis no servidor, nada é grátis
  assert.equal(vale(59990, 599.9), true);
  assert.deepEqual([LIMITE, LIMITE + 1].map(regra.abovePacLimit), [false, true]);
  assert.deepEqual([LIMITE, LIMITE + 1].map((c) => regra.pageShowsFreeShipping(MIN, c)), [true, false]);
  assert.equal(regra.freeShippingRange(MIN), "de R$ 600 a R$ 4.400");
});

test("dados para o Google: sem frete grátis acima do limite, igual abaixo", () => {
  assert.equal(shippingDetails(900000, MIN), undefined);
  assert.equal(shippingDetails(LIMITE + 1, MIN), undefined);
  for (const cents of [60000, 140000, LIMITE]) {
    assert.equal(shippingDetails(cents, MIN).shippingRate.value, 0, cents);
  }
  assert.equal(shippingDetails(59999, MIN), undefined);
});

test("dados para o Google: cada kit conta o próprio preço", () => {
  const box = {
    slug: "box", name: "Booster Box", headline: "", kind: "sealed", game: "pokemon", gameLabel: "Pokémon", format: "", language: "",
    price: 150000, cardPrice: 165000, qty: 10, kits: [{ units: 2, price: 290000, cardPrice: 320000 }, { units: 3, price: 450000, cardPrice: 490000 }],
  };
  const ofertas = sealedProductJsonLd(box, MIN).offers;
  assert.deepEqual(ofertas.map((o) => Boolean(o.shippingDetails)), [true, true, false]);
});

test("feed do Google: só quem está entre o mínimo e o limite sai com PAC grátis", async () => {
  const feed = await buildFeed();
  assert.equal(feed.length, itens.length);
  assert.deepEqual(feed.filter((i) => i.freeShipping).map((i) => i.id).sort(), GRATIS);
  const blocos = (await (await google.GET()).text()).split("<item>").slice(1);
  assert.equal(blocos.length, itens.length);
  const comFrete = blocos.filter((b) => b.includes("<g:shipping>")).map((b) => b.match(/<g:id>([^<]+)/)[1]);
  assert.deepEqual(comFrete.sort(), GRATIS);
});

test("catálogo do Meta não fala de frete", async () => {
  const csv = await (await meta.GET()).text();
  assert.doesNotMatch(csv, /shipping|frete|PAC/i);
});

test("texto para robôs: diz de quanto a quanto o PAC é grátis", async () => {
  assert.match(await (await robos.GET()).text(), /PAC grátis em compras de R\$ 600 a R\$ 4\.400 em produtos, pelo preço no Pix/);
  const completo = await (await robosCompleto.GET()).text();
  assert.match(completo, /Frete grátis no PAC para todo o Brasil em compras de R\$ 600 a R\$ 4\.400 em produtos/);
  assert.match(completo, /se a compra passar de R\$ 4\.400 em produtos/);
});

test("o site todo diz a mesma faixa", async () => {
  const { sealedShipping } = await import("../lib/sealed-faq.ts");
  const faixa = /em compras de R\$ 600 a R\$ 4\.400/;
  assert.match(regra.freeShippingSentence(MIN), faixa);
  assert.match(regra.freeShippingProductSentence(MIN), /de R\$ 600 a R\$ 4\.400 \(valor no Pix\)$/);
  assert.match(sealedShipping(MIN).a, faixa);
  assert.match(sealedShipping(MIN, LIMITE).a, faixa);
  assert.doesNotMatch(sealedShipping(MIN, LIMITE + 1).a, /grátis/);
  assert.equal(regra.freeShippingBarNote(MIN), "FRETE GRATIS NO PAC DE R$ 600 A 4.400 (VALOR NO PIX)");
  const topo = readFileSync(new URL("../components/chrome/AnnouncementBar.tsx", import.meta.url), "utf8");
  assert.match(topo, /freeShippingBarNote\(freeShippingMinBRL\)/);
  // Linha do frete, /frete e carrinho usam a mesma faixa, nunca só o mínimo.
  for (const f of ["components/ui/ShippingFacts", "app/frete/page", "components/cart/CartView"]) {
    const tela = readFileSync(new URL(`../${f}.tsx`, import.meta.url), "utf8");
    assert.match(tela, /freeShippingRange\(/, f);
    assert.doesNotMatch(tela, /freeShippingMinLabel/, f);
  }
});

test("o limite fica entre os valores que a cotação de São Paulo mostrou em 11/12/2026", () => {
  assert.equal(regra.abovePacLimit(438990), false); // Case Radiance: o PAC veio
  assert.equal(regra.PAC_MAX_ITEMS_BRL <= 4461.3, true); // o último valor com PAC
  assert.equal(regra.abovePacLimit(447739), true); // aqui já não veio
});

test("carrinho acima do limite: só a cotação dos itens de agora libera", () => {
  const diz = (cents, pac, sameItems = true) => regra.cartFreeShipping(MIN, cents, pac === null ? null : { pac, sameItems });
  assert.equal(diz(LIMITE, null), "free");
  assert.equal(diz(LIMITE + 1, null), "above"); // sem CEP, com erro ou lista vazia
  assert.equal(diz(445000, true), "quoted");
  assert.equal(diz(900000, true, false), "above"); // a resposta é do carrinho menor
  assert.equal(diz(900000, false), "above");
});

test("carrinho até o limite: a cotação sem PAC vale também enquanto a nova não chega", () => {
  const diz = (cents, quote) => regra.cartFreeShipping(MIN, cents, quote);
  for (const sameItems of [true, false]) {
    assert.equal(diz(438990, { pac: false, sameItems }), "no-pac"); // Goiânia
    assert.equal(diz(45000, { pac: false, sameItems }), "no-pac");
    assert.equal(diz(438990, { pac: true, sameItems }), "free"); // São Paulo
    assert.equal(diz(45000, { pac: true, sameItems }), "missing");
  }
  assert.equal(regra.cartFreeShipping(0, 900000, null), "off");
  assert.equal(regra.cartFreeShipping(5000, 445000, { pac: true, sameItems: true }), "above"); // abaixo do mínimo do servidor não é grátis
});

test("o carrinho não cota o frete: a regra do PAC grátis vale sem cotação", () => {
  const le = (f) => readFileSync(new URL(`../components/cart/${f}.tsx`, import.meta.url), "utf8");
  assert.match(le("CartView"), /<FreeShippingProgress minBRL=\{freeShippingMinBRL\} pixCents=\{total\} quote=\{null\} lines=\{lines\} \/>/);
  assert.match(le("CartView"), /\{state !== "quoted" && \([\s\S]{0,120}Para todo o Brasil/); // sem a linha que cita o limite
});
