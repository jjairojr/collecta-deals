// G1465: o cron do IndexNow mandava cada lote sem try/catch. Uma queda de rede no fetch virava
// 500 e o cron perdia o status dos lotes já mandados. Agora o lote que cai vale 0, a rota responde
// 200 com os status de todos e o lote seguinte ainda vai. O catálogo e a rede são simulados.
import "./hooks.mjs";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";

const REAL = pathToFileURL(path.resolve(import.meta.dirname, "../lib/catalog.ts")).href;
const CATALOG = `data:text/javascript,export * from ${JSON.stringify(REAL)};export async function loadCatalog(){return globalThis.__catalog}export function gradedGames(){return new Set()}`;
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "@/lib/catalog") {
      return { url: CATALOG, shortCircuit: true };
    }
    return next(spec, ctx);
  },
});

const { GET } = await import("../app/api/indexnow/route.ts");

const SEGREDO = "segredo-de-teste";
const pedido = (auth = `Bearer ${SEGREDO}`) =>
  new Request("http://loja/api/indexnow", auth ? { headers: { authorization: auth } } : {});

/** Catálogo no ar com `cartas` cartas novas (cada uma vira um caminho /carta/...). */
function catalogo(cartas = 0, live = true) {
  const agora = new Date().toISOString();
  globalThis.__catalog = {
    live,
    games: [],
    sealed: [],
    accessories: [],
    singles: Array.from({ length: cartas }, (_, i) => ({ slug: `c${i}`, addedAt: agora })),
  };
}

/** Troca o fetch: `respostas[i]` é o status do lote i, ou um Error para a rede cair. */
function rede(respostas) {
  const lotes = [];
  globalThis.fetch = async (url, init) => {
    lotes.push({ url: String(url), corpo: JSON.parse(init.body) });
    const r = respostas[lotes.length - 1];
    if (r instanceof Error) {
      throw r;
    }
    return new Response(null, { status: r });
  };
  return lotes;
}

test.beforeEach(() => {
  process.env.CRON_SECRET = SEGREDO;
});

test("a rede cai no 1º lote: 200, status 0 e o 2º lote ainda vai", async () => {
  catalogo(10_000);
  const lotes = rede([new TypeError("fetch failed"), 202]);
  const res = await GET(pedido());
  assert.equal(res.status, 200);
  const corpo = await res.json();
  assert.deepEqual(corpo.statuses, [0, 202]);
  assert.equal(corpo.status, 0);
  assert.equal(lotes.length, 2);
  const mandados = lotes[0].corpo.urlList.length + lotes[1].corpo.urlList.length;
  assert.equal(lotes[0].corpo.urlList.length, 10_000);
  assert.equal(mandados, corpo.submitted);
  assert.ok(corpo.submitted > 10_000);
  assert.equal(new Set([...lotes[0].corpo.urlList, ...lotes[1].corpo.urlList]).size, mandados);
});

test("a rede cai no último lote: o status do 1º fica guardado", async () => {
  catalogo(10_000);
  rede([200, new Error("ECONNRESET")]);
  const res = await GET(pedido());
  assert.equal(res.status, 200);
  const corpo = await res.json();
  assert.deepEqual(corpo.statuses, [200, 0]);
  assert.equal(corpo.status, 200);
});

test("lote só, sem queda: o status do IndexNow passa como veio, até um 429", async () => {
  catalogo(3);
  const lotes = rede([429]);
  const corpo = await (await GET(pedido())).json();
  assert.deepEqual(corpo.statuses, [429]);
  assert.equal(corpo.status, 429);
  assert.equal(lotes[0].url, "https://api.indexnow.org/indexnow");
  assert.equal(lotes[0].corpo.key, "8dcbe9217ff8190a0eeac3fa63ed1bac");
  assert.ok(lotes[0].corpo.urlList.some((u) => u.endsWith("/carta/c2")));
});

test("sem CRON_SECRET, sem o Bearer certo ou com o catálogo fora: nada vai ao IndexNow", async () => {
  catalogo(3);
  const lotes = rede([200]);
  delete process.env.CRON_SECRET;
  assert.equal((await GET(pedido())).status, 503);
  process.env.CRON_SECRET = SEGREDO;
  assert.equal((await GET(pedido("Bearer outro"))).status, 401);
  assert.equal((await GET(pedido(null))).status, 401);
  catalogo(3, false);
  assert.equal((await GET(pedido())).status, 503);
  assert.equal(lotes.length, 0);
});
