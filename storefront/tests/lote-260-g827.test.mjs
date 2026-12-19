import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 260, G827 (E302): o sitemap leva a data do lote só nas páginas que ele muda: a home
// (modelo próprio) e a lista dos selados japoneses (data própria). As outras listas e os
// produtos ficam com a data que já tinham. Catálogo do lote 168a, sem dado de cliente.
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

const { MODEL_UPDATED, PAGE_UPDATED, withPageDate } = await import("../lib/sitemap-dates.ts");
const { default: sitemap } = await import("../app/sitemap.ts");

const JAPONES = "/selado/pokemon/japones";
const LOTE = "2026-12-19";
const agora = new Date("2026-12-20T12:00:00Z");

test("G827: a home e a lista dos japoneses levam a data do lote", () => {
  assert.equal(MODEL_UPDATED.home, LOTE);
  assert.equal(PAGE_UPDATED[JAPONES], LOTE);
});

test("G827: a data própria só ganha de data mais antiga, e nunca passa de agora", () => {
  assert.equal(withPageDate(JAPONES, "2026-12-14", agora), LOTE);
  assert.equal(withPageDate(JAPONES, undefined, agora), LOTE);
  assert.equal(withPageDate(JAPONES, "2026-12-20T10:00:00Z", agora), "2026-12-20T10:00:00Z");
  assert.equal(withPageDate(JAPONES, "2026-12-14", new Date("2026-12-18T00:00:00Z")), "2026-12-18T00:00:00.000Z");
  assert.equal(withPageDate("/selado/pokemon/booster-box", "2026-12-14", agora), "2026-12-14");
});

test("G827: no sitemap, só a home e a lista dos japoneses saem com a data do lote", async () => {
  const urls = await sitemap();
  const at = (path) => urls.find((u) => new URL(u.url).pathname === path)?.lastModified;
  assert.equal(at("/"), LOTE);
  assert.equal(at(JAPONES), LOTE);
  assert.equal(at("/selado"), MODEL_UPDATED.lista);
  assert.equal(at("/selado/pokemon"), MODEL_UPDATED.lista);
  const comLote = urls.filter((u) => String(u.lastModified).startsWith(LOTE)).map((u) => new URL(u.url).pathname);
  assert.deepEqual(comLote.sort(), ["/", JAPONES].sort());
});
