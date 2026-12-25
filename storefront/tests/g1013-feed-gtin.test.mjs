import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import "./hooks.mjs";

// G1013 (Lead, 23/12): o feed do Google só manda g:gtin quando o código confere
// no dígito GS1 e não começa com 2. Senão sai como hoje: identifier_exists=no.
const selado = (id, gtin) => ({
  sku: id, slug: id, game: "pokemon", gameLabel: "Pokémon", kind: "sealed", number: "", name: `Caixa ${id}`, set: "SEALED",
  qty: 2, imageURL: `https://exemplo.test/${id}.jpg`, askBRL: 5000, askUSD: 0, cardBRL: 5500, gtin,
});
const acessorio = (id, gtin) => ({ ...selado(id, gtin), game: "", gameLabel: "", kind: "accessory", name: `Fichário ${id}`, set: "ACESSORIO" });

const ITENS = [
  selado("ean13", "7896192380340"),
  selado("upc12", "810199502014"),
  selado("ean8", "96385074"),
  selado("com-hifen", "789-6192-36970-3"),
  selado("digito-errado", "7896192380341"),
  selado("comeca-com-2", "2000000000008"),
  selado("letra", "78961923803A0"),
  selado("quatorze", "12345678901231"),
  selado("vazio", undefined),
  acessorio("acessorio-ok", "810155276201"),
  acessorio("acessorio-errado", "810199502015"),
];

process.env.STOREFRONT_API = "https://api.exemplo.test";
globalThis.fetch = async () =>
  new Response(JSON.stringify({ fxRate: 5, count: ITENS.length, items: ITENS, soldOut: [], kits: [], freeShippingMinBRL: 0 }), {
    headers: { "content-type": "application/json" },
  });

const google = await import("../app/feed/google.xml/route.ts");
const { feedGtin, readGtin } = await import("../lib/gtin.ts");
const xml = await (await google.GET()).text();
const item = (id) => {
  const bloco = xml.split("<item>").find((b) => b.includes(`<g:id>${id}</g:id>`));
  assert.ok(bloco, `item ${id} no feed`);
  return bloco;
};
const gtinDe = (id) => item(id).match(/<g:gtin>(.*?)<\/g:gtin>/)?.[1];
const semCodigo = (id) => item(id).includes("<g:identifier_exists>no</g:identifier_exists>");

test("código que confere vai como g:gtin, nos 3 formatos", () => {
  assert.equal(gtinDe("ean13"), "7896192380340");
  assert.equal(gtinDe("upc12"), "810199502014");
  assert.equal(gtinDe("ean8"), "96385074");
  assert.equal(gtinDe("acessorio-ok"), "810155276201");
  for (const id of ["ean13", "upc12", "ean8", "acessorio-ok"]) assert.equal(semCodigo(id), false, id);
});

test("hífen digitado no painel sai limpo, só com os números", () => {
  assert.equal(gtinDe("com-hifen"), "7896192369703");
});

test("código que não confere sai como hoje: sem g:gtin e com identifier_exists=no", () => {
  for (const id of ["digito-errado", "letra", "quatorze", "acessorio-errado", "vazio"]) {
    assert.equal(gtinDe(id), undefined, id);
    assert.equal(semCodigo(id), true, id);
  }
});

test("começa com 2 (uso interno de loja): confere no dígito, mas não vai ao Google", () => {
  assert.equal(gtinDe("comeca-com-2"), undefined);
  assert.equal(semCodigo("comeca-com-2"), true);
});

test("todo item tem g:gtin ou identifier_exists, nunca os dois e nunca nenhum", () => {
  for (const { slug } of ITENS) {
    assert.notEqual(gtinDe(slug) !== undefined, semCodigo(slug), slug);
  }
});

test("os códigos do catálogo de teste continuam indo ao feed iguais", () => {
  const codigos = [...readFileSync(new URL("./catalogo-168a.json", import.meta.url), "utf8").matchAll(/"gtin":\s*"([^"]*)"/g)].map((m) => m[1]);
  assert.ok(codigos.length >= 20, "achou os códigos");
  for (const c of codigos) assert.equal(feedGtin(c), c, c);
});

test("feedGtin: só o ok sem prefixo 2 passa", () => {
  assert.equal(feedGtin("7896192380340"), "7896192380340");
  assert.equal(feedGtin(" 7 896192 38034 0 "), "7896192380340");
  // Os 3 formatos com 2 na frente e dígito certo: a leitura é ok, mas não vão ao feed.
  for (const [c, formato] of [["20000004", "EAN-8"], ["200000000004", "UPC-12"], ["2000000000008", "EAN-13"], ["2900000000001", "EAN-13"]]) {
    assert.deepEqual(readGtin(c), { kind: "ok", value: c, format: formato, internal: true }, c);
    assert.equal(feedGtin(c), undefined, c);
  }
  for (const t of [undefined, "", "7896192380341", "ABC", "1234567"]) assert.equal(feedGtin(t), undefined, String(t));
});

// G1013, parte 2 (Lead, 23/12): o JSON-LD da página segue a mesma regra do feed.
// Código que não confere ou que começa com 2 não sai como gtin no Google da página.
test("JSON-LD da página: mesmo gtin do feed, e nada quando o código não confere", async () => {
  const { loadCatalog } = await import("../lib/catalog.ts");
  const { sealedProductJsonLd, accessoryProductJsonLd } = await import("../lib/seo.ts");
  const catalogo = await loadCatalog();
  const pagina = {};
  for (const s of catalogo.sealed) pagina[s.slug] = sealedProductJsonLd(s);
  for (const a of catalogo.accessories) pagina[a.slug] = accessoryProductJsonLd(a);
  assert.equal(Object.keys(pagina).length, ITENS.length, "todos os itens têm página");
  assert.equal(pagina["ean13"].gtin, "7896192380340");
  assert.equal(pagina["com-hifen"].gtin, "7896192369703");
  assert.equal(pagina["acessorio-ok"].gtin, "810155276201");
  for (const id of ["digito-errado", "comeca-com-2", "letra", "quatorze", "vazio", "acessorio-errado"]) {
    assert.equal(pagina[id].gtin, undefined, id);
    assert.doesNotMatch(JSON.stringify(pagina[id]), /"gtin"/, id);
  }
  for (const { slug } of ITENS) assert.equal(pagina[slug].gtin, gtinDe(slug), `página = feed em ${slug}`);
});
