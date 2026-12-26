import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

// G1169 (Explorer, E475): o título das cartas mudou em 25/12 (G1090, G1110), mas o sitemap
// dizia que a página de produto não mudava desde 14/12. E os 2 Vendetta, que a loja
// confirmou em inglês (G104, via CEO, 25/12), ganham o idioma. O Radiance fica sem idioma
// até a loja confirmar a embalagem. Nada de preço, frete ou oferta muda.

const { MODEL_UPDATED, pageLastModified } = await import("../lib/sitemap-dates.ts");
const { SEALED_LANGUAGE } = await import("../lib/sealed-language.ts");
const { loadCatalog } = await import("../lib/catalog.ts");
const { sealedProductJsonLd } = await import("../lib/seo.ts");

const BOX = "riftbound-caixa-de-booster-vendetta-en";
const BOOSTER = "riftbound-booster-riftbound-vendetta";
const RADIANCE = "riftbound-booster-riftbound-radiance";

test("a página de produto mudou em 25/12: uma carta de antes do dia leva 25/12 no sitemap", () => {
  assert.equal(MODEL_UPDATED.produto, "2026-12-25");
  const depois = new Date("2026-12-27T12:00:00Z");
  assert.equal(pageLastModified("produto", "2026-12-14T10:00:00Z", depois), "2026-12-25");
  // O resto do sitemap não muda neste lote.
  assert.equal(MODEL_UPDATED.home, "2026-12-14");
  assert.equal(MODEL_UPDATED.lista, "2026-12-14");
  assert.equal(MODEL_UPDATED.guia, "2026-12-14");
});

test("os 2 Vendetta estão em inglês; o Radiance avulso continua sem idioma", () => {
  assert.equal(SEALED_LANGUAGE[BOX], "Inglês");
  assert.equal(SEALED_LANGUAGE[BOOSTER], "Inglês");
  assert.equal(SEALED_LANGUAGE[RADIANCE], undefined);
});

const cru = (slug, name, gtin) => ({
  sku: `sealed|riftbound|${name.toLowerCase()}|||`, kind: "sealed", game: "riftbound", gameLabel: "Riftbound",
  slug, name, gtin, number: "", set: "", qty: 3, askBRL: 700, imageURL: `/uploads/${slug}.webp`, addedAt: "2026-10-07",
});

async function jsonLd() {
  process.env.STOREFRONT_API = "http://loja";
  globalThis.fetch = async () =>
    Response.json({
      items: [
        cru(BOX, "Caixa de Booster - Vendetta", "810155275785"),
        cru(BOOSTER, "Booster Riftbound Vendetta", "810155275808"),
        cru(RADIANCE, "Booster Riftbound Radiance"),
      ],
      soldOut: [],
    });
  const c = await loadCatalog();
  return Object.fromEntries(c.sealed.map((p) => [p.slug, sealedProductJsonLd(p, 300)]));
}

test("no JSON-LD dos 2 Vendetta só entra o idioma: oferta, frete, preço e GTIN ficam iguais", async (t) => {
  const guardada = { ...SEALED_LANGUAGE };
  t.after(() => Object.assign(SEALED_LANGUAGE, guardada));
  delete SEALED_LANGUAGE[BOX];
  delete SEALED_LANGUAGE[BOOSTER];
  const antes = await jsonLd();
  Object.assign(SEALED_LANGUAGE, guardada);
  const depois = await jsonLd();

  for (const slug of [BOX, BOOSTER]) {
    const a = antes[slug];
    const d = depois[slug];
    assert.equal(a.additionalProperty.some((p) => p.name === "Idioma"), false, slug);
    assert.deepEqual(d.additionalProperty.filter((p) => p.name === "Idioma"), [{ "@type": "PropertyValue", name: "Idioma", value: "Inglês" }]);
    assert.match(d.description, /^.+ — produto selado de Riftbound em Inglês, lacre original\./);
    assert.equal(d.description.replace(" em Inglês,", ","), a.description);
    const { description: _a, additionalProperty: _ap, ...restoAntes } = a;
    const { description: _d, additionalProperty: _dp, ...restoDepois } = d;
    assert.deepEqual(restoDepois, restoAntes, slug);
  }
  // O Radiance avulso, sem idioma confirmado, não muda.
  assert.deepEqual(depois[RADIANCE], antes[RADIANCE]);
  assert.equal(depois[RADIANCE].additionalProperty.some((p) => p.name === "Idioma"), false);
});
