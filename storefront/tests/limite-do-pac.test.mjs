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
  const vale = (cents, min = MIN) => regra.shipsFree(min, cents);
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

test("feed do Google: só quem está entre o mínimo e o limite sai com frete grátis", async () => {
  const feed = await buildFeed();
  assert.equal(feed.length, itens.length);
  assert.deepEqual(feed.filter((i) => i.freeShipping).map((i) => i.id).sort(), GRATIS);
  const blocos = (await (await google.GET()).text()).split("<item>").slice(1);
  assert.equal(blocos.length, itens.length);
  const comFrete = blocos.filter((b) => b.includes("<g:shipping>")).map((b) => b.match(/<g:id>([^<]+)/)[1]);
  assert.deepEqual(comFrete.sort(), GRATIS);
  // O grátis é a opção mais barata, não o PAC (Jairo, 12/12/2026).
  for (const b of blocos.filter((x) => x.includes("<g:shipping>"))) {
    assert.match(b, /<g:service>Frete grátis<\/g:service>/);
    assert.doesNotMatch(b, /<g:service>PAC/);
  }
});

test("catálogo do Meta não fala de frete", async () => {
  const csv = await (await meta.GET()).text();
  assert.doesNotMatch(csv, /shipping|frete|PAC/i);
});

test("texto para robôs: diz de quanto a quanto o frete é grátis e em qual opção", async () => {
  assert.match(await (await robos.GET()).text(), /frete grátis em compras de R\$ 600 a R\$ 4\.400 em produtos, pelo preço no Pix: na opção mais barata;/);
  const completo = await (await robosCompleto.GET()).text();
  assert.match(completo, /Frete grátis para todo o Brasil em compras de R\$ 600 a R\$ 4\.400 em produtos/);
  assert.match(completo, /a opção de envio mais barata para o CEP sai de graça/);
  assert.doesNotMatch(completo, /opção PAC|Se o PAC|Mini Envios/);
  assert.match(completo, /Se a compra passar de R\$ 4\.400 em produtos, não há opção grátis/);
});

test("o site todo diz a mesma faixa", async () => {
  const { sealedShipping } = await import("../lib/sealed-faq.ts");
  const faixa = /em compras de R\$ 600 a R\$ 4\.400/;
  assert.match(regra.freeShippingSentence(MIN), faixa);
  assert.match(regra.freeShippingProductSentence(MIN), /de R\$ 600 a R\$ 4\.400 \(valor no Pix\): na opção mais barata$/);
  assert.match(sealedShipping(MIN).a, faixa);
  assert.match(sealedShipping(MIN, LIMITE).a, faixa);
  assert.doesNotMatch(sealedShipping(MIN, LIMITE + 1).a, /grátis/);
  assert.equal(regra.freeShippingBarNote(MIN), "FRETE GRATIS DE R$ 600 A 4.400 (VALOR NO PIX)");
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

test("carrinho: do mínimo ao limite é grátis, sem depender do CEP", () => {
  const diz = (cents, min = MIN) => regra.cartFreeShipping(min, cents);
  assert.deepEqual([59999, 60000, LIMITE, LIMITE + 1].map((c) => diz(c)), ["missing", "free", "free", "above"]);
  assert.equal(diz(900000, 0), "off");
});

test("o teto do site é o do servidor, e nenhuma tela promete só o PAC", () => {
  const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  assert.equal(Number(le("../internal/shipping/shipping.go").match(/const FreeMaxItemsBRL = (\d+)/)[1]), regra.PAC_MAX_ITEMS_BRL);
  for (const f of ["components/cart/CartView.tsx", "components/ui/ShippingFacts.tsx", "app/frete/page.tsx", "app/llms-full.txt/route.ts", "lib/llms.ts", "lib/free-shipping.ts"]) {
    assert.doesNotMatch(le(f), /gr[áa]tis no PAC|PAC grátis|não trouxe PAC|o PAC não está disponível|no PAC ou|opção PAC|Mini Envios/i, f);
  }
  // Correção do Jairo (12/12/2026): o grátis é sempre a opção mais barata, nas duas regras.
  assert.equal(regra.FREE_OPTION, "na opção mais barata");
  assert.match(le("app/frete/page.tsx"), /a opção de envio mais barata para o seu CEP\s+sai de graça/);
  assert.match(le("components/cart/CartView.tsx"), /<FreeShippingProgress minBRL=\{freeShippingMinBRL\} pixCents=\{total\} lines=\{lines\} boosterDeal=\{boosterDeal\} \/>/);
});
