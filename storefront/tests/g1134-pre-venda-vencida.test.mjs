import assert from "node:assert/strict";
import test from "node:test";
import "./hooks.mjs";

// G1134: passada a data de envio, o item sai de pré-venda sozinho, no feed e na página.
// Com unidade, em estoque. Sem unidade, esgotado. Nunca em estoque sem unidade.
// Itens de mentira: hoje não há nenhum assim no ar.

const VENCIDA = "2020-01-01";
const FUTURA = "2999-12-31";

const item = (id, kind, extra) => ({
  sku: id, slug: id, game: "pokemon", gameLabel: "Pokémon", kind, number: "", name: `Caixa ${id}`, set: "SEALED",
  qty: 3, imageURL: `https://exemplo.test/${id}.jpg`, askBRL: 300, askUSD: 0, cardBRL: 330, ...extra,
});
const comEstoque = item("selado-vencido", "sealed", { shipsFrom: VENCIDA });
const semEstoque = item("selado-vencido-esgotado", "sealed", { shipsFrom: VENCIDA, qty: 0 });
const acessorio = item("acessorio-vencido", "accessory", { game: "", gameLabel: "", set: "ACESSORIO", shipsFrom: VENCIDA, qty: 2 });
const futuro = item("selado-futuro", "sealed", { shipsFrom: FUTURA });

process.env.STOREFRONT_API = "https://api.exemplo.test";
globalThis.fetch = async () =>
  new Response(JSON.stringify({
    fxRate: 5, count: 3, freeShippingMinBRL: 0, kits: [],
    items: [comEstoque, acessorio, futuro],
    soldOut: [semEstoque],
  }), { headers: { "content-type": "application/json" } });

const { loadCatalog, loadSealedDetail, loadAccessoryDetail } = await import("../lib/catalog.ts");
const { sealedProductJsonLd, accessoryProductJsonLd } = await import("../lib/seo.ts");
const { productFaq } = await import("../lib/sealed-faq.ts");
const google = await import("../app/feed/google.xml/route.ts");
const meta = await import("../app/feed/meta.csv/route.ts");

const detalhe = async (slug) => (await loadSealedDetail(slug)).item;
const oferta = (ld) => (Array.isArray(ld.offers) ? ld.offers[0] : ld.offers);

test("G1134.1 feed do Google: data vencida com estoque vira in_stock, sem availability_date", async () => {
  const xml = await (await google.GET()).text();
  const bloco = (id) => xml.split("<item>").find((b) => b.includes(`<g:id>${id}</g:id>`));
  for (const id of ["selado-vencido", "acessorio-vencido"]) {
    assert.match(bloco(id), /<g:availability>in_stock<\/g:availability>/, id);
    assert.doesNotMatch(bloco(id), /preorder|availability_date/, id);
  }
  // Data que ainda vale: segue em pré-venda, com a data.
  assert.match(bloco("selado-futuro"), /<g:availability>preorder<\/g:availability>/);
  assert.match(bloco("selado-futuro"), /<g:availability_date>2999-12-31T00:00-03:00<\/g:availability_date>/);
  // Sem unidade não entra no feed como em estoque.
  assert.equal(bloco("selado-vencido-esgotado"), undefined);
});

test("G1134.2 catálogo do Meta: data vencida com estoque vira in stock", async () => {
  const linhas = (await (await meta.GET()).text()).trim().split("\n").slice(1).map((l) => JSON.parse(`[${l}]`));
  const status = Object.fromEntries(linhas.map((l) => [l[0], l[3]]));
  assert.equal(status["selado-vencido"], "in stock");
  assert.equal(status["acessorio-vencido"], "in stock");
  assert.equal(status["selado-futuro"], "preorder");
});

test("G1134.3 página com estoque: sai de pré-venda na tela e nos dados estruturados", async () => {
  const s = await detalhe("selado-vencido");
  assert.equal(s.shipsFrom, undefined);
  assert.equal(s.badge, "LACRADO");
  assert.equal(s.soldOut, undefined);
  const o = oferta(sealedProductJsonLd(s));
  assert.equal(o.availability, "https://schema.org/InStock");
  assert.equal(o.availabilityStarts, undefined);
  assert.ok(!productFaq(s, undefined).some((f) => /pré-venda/i.test(f.q)));

  const a = (await loadAccessoryDetail("acessorio-vencido")).item;
  assert.equal(a.shipsFrom, undefined);
  assert.equal(a.badge, "ACESSORIO");
  assert.equal(oferta(accessoryProductJsonLd(a)).availability, "https://schema.org/InStock");

  const lista = await loadCatalog();
  assert.equal(lista.sealed.find((p) => p.slug === "selado-vencido").shipsFrom, undefined);
});

test("G1134.4 página sem estoque: vira esgotado, sem pré-venda", async () => {
  const s = await detalhe("selado-vencido-esgotado");
  assert.equal(s.soldOut, true);
  assert.equal(s.shipsFrom, undefined);
  assert.equal(s.badge, "LACRADO");
  const o = oferta(sealedProductJsonLd(s));
  assert.equal(o.availability, "https://schema.org/OutOfStock");
  assert.equal(o.availabilityStarts, undefined);
  assert.ok(!productFaq(s, undefined).some((f) => /pré-venda/i.test(f.q)));
});

test("G1134.5 data que ainda vale: continua pré-venda, com a data", async () => {
  const s = await detalhe("selado-futuro");
  assert.equal(s.shipsFrom, FUTURA);
  assert.equal(s.badge, "PRE-VENDA");
  const o = oferta(sealedProductJsonLd(s));
  assert.equal(o.availability, "https://schema.org/PreOrder");
  assert.equal(o.availabilityStarts, FUTURA);
});

test("G1134.6 nunca em estoque sem unidade, mesmo com a data vencida na mão", () => {
  const base = { kind: "sealed", slug: "x", sku: "x", game: "pokemon", gameLabel: "Pokémon", name: "Caixa X", price: 30000 };
  const ld = (extra) => oferta(sealedProductJsonLd({ ...base, ...extra })).availability;
  assert.equal(ld({ shipsFrom: VENCIDA, qty: 2 }), "https://schema.org/InStock");
  assert.equal(ld({ shipsFrom: VENCIDA, qty: 0 }), "https://schema.org/OutOfStock");
  assert.equal(ld({ shipsFrom: VENCIDA, qty: 0, soldOut: true }), "https://schema.org/OutOfStock");
  assert.equal(ld({ shipsFrom: FUTURA, qty: 0 }), "https://schema.org/OutOfStock");
  const acc = (extra) => oferta(accessoryProductJsonLd({ ...base, kind: "accessory", ...extra })).availability;
  assert.equal(acc({ shipsFrom: VENCIDA, qty: 1 }), "https://schema.org/InStock");
  assert.equal(acc({ shipsFrom: VENCIDA, qty: 0 }), "https://schema.org/OutOfStock");
});

test("G1134.7 kit de item com data vencida: em estoque só com unidades para o kit", () => {
  const s = {
    kind: "sealed", slug: "x", sku: "x", game: "pokemon", gameLabel: "Pokémon", name: "Caixa X", price: 30000, qty: 3,
    shipsFrom: VENCIDA, kits: [{ sku: "x#2", units: 2, price: 58000 }, { sku: "x#5", units: 5, price: 140000 }],
  };
  const offers = sealedProductJsonLd(s).offers.map((o) => o.availability);
  assert.deepEqual(offers, ["https://schema.org/InStock", "https://schema.org/InStock", "https://schema.org/OutOfStock"]);
});
