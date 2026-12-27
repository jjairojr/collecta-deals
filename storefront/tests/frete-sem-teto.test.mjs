import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import "./hooks.mjs";

const MIN = 600;

// Lote 163 (Jairo, 12/12/2026: "Sim, tirar o teto"): do mínimo para cima tudo é grátis na opção mais barata,
// sem o teto de R$ 4.400. O mesmo catálogo serve o feed e os textos: carta, selado e acessório em volta do mínimo e bem acima.
const produto = (id, kind, askBRL, extra = {}) => ({
  sku: id, slug: id, game: kind === "accessory" ? "" : "pokemon", gameLabel: kind === "accessory" ? "" : "Pokémon", kind,
  number: kind ? "" : "4/102", name: id, set: !kind ? "Base Set" : "SEALED", qty: 5,
  imageURL: `https://exemplo.test/${id}.jpg`, askBRL, askUSD: 0, cardBRL: askBRL * 1.1, ...extra,
});
const PRECOS = { "carta-barata": 50, "carta-um-centavo-abaixo": 599.99, "carta-no-minimo": 600, "carta-de-4400": 4400.01, "carta-cara": 9000 };
const itens = [
  ...Object.entries(PRECOS).map(([id, p]) => produto(id, "", p)),
  produto("oitenta-boosters", "sealed", 4472), produto("case-radiance", "sealed", 4389.9), produto("selado-caro", "sealed", 5000),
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

const GRATIS = ["acessorio-medio", "carta-cara", "carta-de-4400", "carta-no-minimo", "case-radiance", "oitenta-boosters", "selado-caro"];
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("a regra: do mínimo para cima, sem teto", () => {
  const vale = (cents, min = MIN) => regra.shipsFree(min, cents);
  assert.deepEqual([59999, 60000, 440000, 440001, 447200, 500000, 900000].map((c) => vale(c)), [false, true, true, true, true, true, true]);
  assert.equal(vale(900000, 0), false); // sem frete grátis no servidor, nada é grátis
  assert.equal(vale(59990, 599.9), true);
  assert.equal(regra.freeShippingRange(MIN), "a partir de R$\u00a0600");
  assert.equal(regra.PAC_MAX_ITEMS_BRL, undefined);
  assert.equal(regra.PAC_MAX_LABEL, undefined);
  assert.equal(regra.abovePacLimit, undefined);
});

test("carrinho: do mínimo para cima é grátis, em qualquer valor, sem depender do CEP", () => {
  const diz = (cents, min = MIN) => regra.cartFreeShipping(min, cents);
  assert.deepEqual([59999, 60000, 440001, 447200, 500000].map((c) => diz(c)), ["missing", "free", "free", "free", "free"]);
  assert.equal(diz(900000, 0), "off");
});

test("80 boosters (R$ 4.472): a linha do booster não pede mais nada, a regra dos reais já dá o grátis", () => {
  const deal = { sku: "b", qty: 3, name: "Booster", kitUnits: {} };
  const linhas = [{ sku: "b", qty: 80 }];
  assert.equal(regra.cartLineBoosterNote(deal, linhas, linhas[0], 99, MIN, 447200), null);
});

test("dados para o Google: frete grátis do mínimo para cima, também acima de R$ 4.400", () => {
  assert.equal(shippingDetails(59999, MIN), undefined);
  for (const cents of [60000, 440000, 440001, 447200, 900000]) {
    assert.equal(shippingDetails(cents, MIN).shippingRate.value, 0, cents);
  }
  assert.equal(shippingDetails(900000, 0), undefined);
});

test("dados para o Google: cada kit conta o próprio preço, e kit caro também é grátis", () => {
  const box = {
    slug: "box", name: "Booster Box", headline: "", kind: "sealed", game: "pokemon", gameLabel: "Pokémon", format: "", language: "",
    price: 150000, cardPrice: 165000, qty: 10, kits: [{ units: 2, price: 290000, cardPrice: 320000 }, { units: 3, price: 450000, cardPrice: 490000 }],
  };
  assert.deepEqual(sealedProductJsonLd(box, MIN).offers.map((o) => Boolean(o.shippingDetails)), [true, true, true]);
});

test("feed do Google: tudo do mínimo para cima sai com frete grátis, na opção mais barata", async () => {
  const feed = await buildFeed();
  assert.equal(feed.length, itens.length);
  assert.deepEqual(feed.filter((i) => i.freeShipping).map((i) => i.id).sort(), GRATIS);
  const blocos = (await (await google.GET()).text()).split("<item>").slice(1);
  assert.equal(blocos.length, itens.length);
  const comFrete = blocos.filter((b) => b.includes("<g:shipping>")).map((b) => b.match(/<g:id>([^<]+)/)[1]);
  assert.deepEqual(comFrete.sort(), GRATIS);
  for (const b of blocos.filter((x) => x.includes("<g:shipping>"))) {
    assert.match(b, /<g:service>Frete grátis<\/g:service>/);
    assert.doesNotMatch(b, /<g:service>PAC/);
  }
});

test("catálogo do Meta não fala de frete", async () => {
  const csv = await (await meta.GET()).text();
  assert.doesNotMatch(csv, /shipping|frete|PAC/i);
});

test("texto para robôs: a partir de R$ 600, em qualquer valor, na opção mais barata", async () => {
  // Lote 167 (G547): a frase única, minúscula no meio da linha da Entrega.
  assert.match(await (await robos.GET()).text(), /; frete grátis na opção mais barata em compras a partir de R\$\u00a0600 \(valor no Pix\); postagem/);
  const completo = await (await robosCompleto.GET()).text();
  assert.match(completo, /Frete grátis na opção mais barata em compras a partir de R\$\u00a0600 \(valor no Pix\)\. Vale para todo o Brasil/);
  assert.match(completo, /a opção de envio mais barata para o CEP sai de graça\./);
  assert.doesNotMatch(completo, /seja qual for o valor da compra/);
  assert.doesNotMatch(completo, /opção PAC|Se o PAC|Mini Envios|4\.400|não há opção grátis/);
});

test("o site todo diz a mesma regra, a partir de R$ 600", async () => {
  const { sealedShipping } = await import("../lib/sealed-faq.ts");
  const faixa = /em compras a partir de R\$\u00a0600/;
  // Lote 167 (G547): uma frase inteira e uma curta, no lugar das seis.
  assert.equal(regra.freeShippingRule(MIN), "Frete grátis na opção mais barata em compras a partir de R$\u00a0600 (valor no Pix).");
  assert.equal(regra.freeShippingShort(MIN), "Frete grátis a partir de R$\u00a0600 (valor no Pix)");
  assert.equal(regra.freeShippingSentence, undefined);
  assert.equal(regra.freeShippingProductSentence, undefined);
  assert.match(sealedShipping(MIN).a, faixa);
  // O selo e a linha do produto usam a curta (lote 164).
  assert.equal(regra.freeShippingBanner(MIN), "Frete grátis a partir de R$\u00a0600 (valor no Pix)");
  // Faixa de fatos, /frete e carrinho usam a regra, nunca só o mínimo.
  for (const f of ["components/ui/ShippingFacts", "app/frete/page", "components/cart/CartView"]) {
    const tela = le(`${f}.tsx`);
    assert.match(tela, /freeShippingRange\(|freeShippingRule\(/, f);
    assert.doesNotMatch(tela, /freeShippingMinLabel/, f);
  }
  // Página do produto: a frase do frete grátis vale para qualquer preço.
  assert.match(le("components/product/FreeShippingNote.tsx"), /\{minBRL > 0 && \(/);
  // G1352: a FAQ da carta saiu para lib/single-faq.ts.
  assert.match(le("lib/single-faq.ts"), /\$\{freeShippingMinBRL > 0 \? ` \$\{freeShippingRule\(freeShippingMinBRL\)\}` : ""\}/);
});

test("nenhuma tela cita teto nem promete só o PAC", () => {
  const telas = [
    "components/cart/CartView.tsx", "components/ui/ShippingFacts.tsx", "components/product/FreeShippingNote.tsx",
    "components/checkout/CheckoutView.tsx", "app/frete/page.tsx", "app/llms-full.txt/route.ts", "app/llms.txt/route.ts",
    "lib/llms.ts", "lib/free-shipping.ts", "lib/seo.ts", "lib/sealed-faq.ts",
  ];
  for (const f of telas) {
    const s = le(f);
    assert.doesNotMatch(s, /4\.400|4400|PAC_MAX|abovePacLimit|"above"|não há opção (de frete )?grátis/, f);
    assert.doesNotMatch(s, /gr[áa]tis no PAC|PAC grátis|não trouxe PAC|o PAC não está disponível|no PAC ou|opção PAC|Mini Envios/i, f);
  }
  // Correção do Jairo (12/12/2026): o grátis é sempre a opção mais barata, nas duas regras.
  assert.equal(regra.FREE_OPTION, "na opção mais barata");
  assert.match(le("app/frete/page.tsx"), /a opção de envio mais barata para o seu CEP\s+sai de graça\./);
  assert.match(le("components/cart/CartView.tsx"), /<FreeShippingProgress minBRL=\{freeShippingMinBRL\} pixCents=\{total\} lines=\{lines\} boosterDeal=\{boosterDeal\} keepShopping=\{keepShoppingHref\(lines, gameBySku, openSets\)\} \/>/);
});

// O site só diz "sem teto" com o servidor sem teto (lote 163, #226). Este teste falha enquanto
// internal/shipping/shipping.go tiver o FreeMaxItemsBRL: é o lembrete de não publicar antes.
test("o servidor também não tem teto", () => {
  const go = le("../internal/shipping/shipping.go");
  assert.doesNotMatch(go, /FreeMaxItemsBRL/);
});
