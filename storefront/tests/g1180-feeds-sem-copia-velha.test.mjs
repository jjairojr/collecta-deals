import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

// G1180: às 22:52 UTC de 25/12 o /feed/google.xml veio STALE com age 5294 (88 min) e o
// /feed/meta.csv HIT com age 3269. Com `revalidate = 3600`, a Vercel entrega a cópia velha
// na 1ª visita depois do prazo, e o cabeçalho s-maxage=3600 com stale-while-revalidate=86400
// deixava a CDN guardar o feed por até 1 dia. O Google e a Meta leem poucas vezes por dia,
// então podiam ler um preço de horas atrás. Os dois feeds passam a ser feitos a cada visita,
// com o catálogo da mesma cópia de 60 s que as páginas usam.
const ROUTES = ["../app/feed/google.xml/route.ts", "../app/feed/meta.csv/route.ts"];

const ITEM = {
  sku: "s1", slug: "s1", game: "pokemon", gameLabel: "Pokémon", kind: "sealed", number: "", name: "Caixa s1", set: "SEALED",
  qty: 2, imageURL: "https://exemplo.test/s1.jpg", askBRL: 5000, askUSD: 0, cardBRL: 5500,
};

const calls = [];
process.env.STOREFRONT_API = "https://api.exemplo.test";
globalThis.fetch = async (url, init) => {
  calls.push({ url: String(url), init });
  return new Response(JSON.stringify({ fxRate: 5, count: 1, items: [ITEM], soldOut: [], kits: [], freeShippingMinBRL: 0 }), {
    headers: { "content-type": "application/json" },
  });
};

test("G1180.1: google.xml e meta.csv são feitos a cada visita, sem cópia por tempo", async () => {
  for (const path of ROUTES) {
    const mod = await import(path);
    assert.equal(mod.dynamic, "force-dynamic", path);
    assert.equal(mod.revalidate, undefined, path);
    assert.equal(typeof mod.GET, "function", path);
  }
});

test("G1180.2: a resposta do feed não deixa a CDN guardar cópia", async () => {
  for (const path of ROUTES) {
    const { GET } = await import(path);
    const res = await GET();
    assert.equal(res.status, 200, path);
    const cc = res.headers.get("cache-control") ?? "";
    assert.equal(cc, "no-store", path);
    assert.doesNotMatch(cc, /s-maxage|stale-while-revalidate/, path);
    // O resto do cabeçalho segue como na main.
    assert.equal(res.headers.get("x-robots-tag"), "noindex", path);
    assert.match(res.headers.get("content-type") ?? "", path.includes("google") ? /^application\/xml/ : /^text\/csv/, path);
    assert.match(await res.text(), /Caixa s1/, path);
  }
});

test("G1180.3: o catálogo do feed segue da cópia de 60 s, então a visita não vai direto ao servidor", () => {
  assert.ok(calls.length > 0);
  for (const c of calls) {
    assert.equal(c.url, "https://api.exemplo.test/api/storefront");
    assert.equal(c.init?.next?.revalidate, 60);
    assert.equal(c.init?.cache, undefined);
  }
});
