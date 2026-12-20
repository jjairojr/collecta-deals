import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 263, G827: no sitemap, só a página do booster 30 Anos JP ganha a data do lote; os
// outros produtos, a home e as listas ficam com a data que já tinham. Catálogo do lote 168a.
process.env.STOREFRONT_API = "https://collecta-deals-production.up.railway.app";
process.env.STOREFRONT_TOKEN = "teste";

const catalogo = JSON.parse(readFileSync(new URL("./catalogo-168a.json", import.meta.url), "utf8"));
globalThis.fetch = async (url) => {
  const u = new URL(String(url));
  if (u.pathname === "/api/storefront") {
    return new Response(JSON.stringify(catalogo), { headers: { "content-type": "application/json" } });
  }
  return new Response("", { status: 404 });
};

const { MODEL_UPDATED, PAGE_UPDATED, itemOrPageAt, pageLastModified } = await import("../lib/sitemap-dates.ts");
const { default: sitemap } = await import("../app/sitemap.ts");

const BOOSTER = "/selado/pokemon-30th-booster-jp";

test("G827: só o booster 30 Anos JP tem data própria", () => {
  assert.deepEqual(Object.keys(PAGE_UPDATED), [BOOSTER]);
  assert.equal(PAGE_UPDATED[BOOSTER], "2026-12-19");
});

test("G827: a data da página só ganha de item mais antigo", () => {
  assert.equal(itemOrPageAt(BOOSTER, "2026-10-28T03:20:14Z"), "2026-12-19");
  assert.equal(itemOrPageAt(BOOSTER, "2026-12-20T10:00:00Z"), "2026-12-20T10:00:00Z");
  assert.equal(itemOrPageAt(BOOSTER, undefined), "2026-12-19");
  assert.equal(itemOrPageAt("/selado/pokemon-30th-jap-booster-box", "2026-10-31T00:40:07Z"), "2026-10-31T00:40:07Z");
  assert.equal(itemOrPageAt("/selado/pokemon-30th-jap-booster-box", undefined), undefined);
});

test("G827: no sitemap, o booster muda e o resto fica igual", async () => {
  const urls = await sitemap();
  const at = (path) => urls.find((u) => new URL(u.url).pathname === path)?.lastModified;
  assert.equal(at(BOOSTER), pageLastModified("produto", "2026-12-19"));
  assert.equal(at("/selado/pokemon-30th-jap-booster-box"), MODEL_UPDATED.produto);
  assert.equal(at("/"), MODEL_UPDATED.home);
  assert.equal(at("/selado"), MODEL_UPDATED.lista);
  // Entre os produtos, só o booster sai do addedAt ou da data do modelo.
  const produtos = urls.filter((u) => /^\/(selado|carta|acessorio)\/[^/]+$/.test(new URL(u.url).pathname));
  if (MODEL_UPDATED.produto < "2026-12-19") {
    const comDataDoLote = produtos.filter((u) => String(u.lastModified) === "2026-12-19");
    assert.deepEqual(comDataDoLote.map((u) => new URL(u.url).pathname), [BOOSTER]);
  }
});
