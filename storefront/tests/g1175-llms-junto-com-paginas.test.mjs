import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

// G1175: às 20:52 UTC de 25/12 o /llms.txt e o /llms-full.txt mostravam o Booster 30 JP a
// R$ 74,90, com a página e o feed já em 54,90. Causa: com `revalidate`, a Vercel entrega a
// cópia velha na 1ª visita depois do prazo e só então refaz. Os robôs vêm pouco, então a
// cópia tinha a idade da última visita, não 5 min. As duas rotas passam a ser feitas a cada
// visita, com o catálogo da mesma cópia de 60 s que as páginas usam.
const ROUTES = ["../app/llms.txt/route.ts", "../app/llms-full.txt/route.ts"];

test("G1175.1: llms.txt e llms-full.txt são feitas a cada visita, sem cópia por tempo", async () => {
  for (const path of ROUTES) {
    const mod = await import(path);
    assert.equal(mod.dynamic, "force-dynamic", path);
    assert.equal(mod.revalidate, undefined, path);
    assert.equal(typeof mod.GET, "function", path);
  }
});

test("G1175.2: o catálogo segue da cópia de 60 s, então a visita não vai direto ao servidor", async () => {
  const calls = [];
  const realFetch = globalThis.fetch;
  const realBase = process.env.STOREFRONT_API;
  process.env.STOREFRONT_API = "https://api.exemplo.test";
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    throw new Error("sem rede no teste");
  };
  try {
    const { loadCatalog } = await import("../lib/catalog.ts");
    await assert.rejects(loadCatalog());
  } finally {
    globalThis.fetch = realFetch;
    if (realBase === undefined) delete process.env.STOREFRONT_API;
    else process.env.STOREFRONT_API = realBase;
  }
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.exemplo.test/api/storefront");
  // Com o revalidate explícito no fetch, o force-dynamic da rota não troca por "sem cópia".
  assert.equal(calls[0].init?.next?.revalidate, 60);
  assert.equal(calls[0].init?.cache, undefined);
});

test("G1175.3: no Next instalado, force-dynamic só desliga a cópia do fetch sem revalidate próprio", () => {
  const require = createRequire(import.meta.url);
  const src = readFileSync(require.resolve("next/dist/server/lib/patch-fetch.js"), "utf8");
  const rule = src.match(/const noFetchConfigAndForceDynamic = ([^;]+);/);
  assert.ok(rule, "regra do force-dynamic não achada: confira o G1175.2 na versão nova do Next");
  assert.match(rule[1], /!currentFetchRevalidate/);
  assert.match(rule[1], /workStore\.forceDynamic/);
});
