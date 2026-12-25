import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

// G1091: quando o servidor reinicia, ele dá 502 por uns 18 s. O preço de mercado, a
// checagem da arte e o /img tentam de novo 1 vez num 5xx, e a falha não fica no cache.
// Tudo com servidor de mentira: nenhuma consulta sai da máquina.

process.env.STOREFRONT_API = "http://servidor.teste";

const { fetchUpstream, RETRY_DELAY_MS } = await import("../lib/upstream.ts");
const { loadMarket, MARKET_REVALIDATE, MARKET_FAILURE_REVALIDATE } = await import("../lib/market.ts");
const { cardArtMissing } = await import("../lib/card-art.ts");
const { GET: img } = await import("../app/img/route.ts");

const realFetch = globalThis.fetch;

// Servidor de mentira: cada resposta da fila vale para uma chamada; "rede" lança erro.
// Como o Next na página, uma consulta repetida sem `signal` recebe a resposta da
// primeira, sem chegar ao servidor (createDedupeFetch).
function fakeServer(queue) {
  const calls = [];
  const seen = new Map();
  globalThis.fetch = async (url, init) => {
    const key = String(url);
    if (!init?.signal && seen.has(key)) {
      return seen.get(key).clone();
    }
    const res = await answer(url, init);
    if (!init?.signal) {
      seen.set(key, res.clone());
    }
    return res;
  };
  async function answer(url, init) {
    calls.push({ url: String(url), init: plain(init) });
    const next = queue.length > 1 ? queue.shift() : queue[0];
    if (next === "rede") {
      throw new TypeError("fetch failed");
    }
    if (typeof next === "number") {
      return new Response(next === 404 ? "not found" : "bad gateway", { status: next });
    }
    return new Response(JSON.stringify(next), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  return calls;
}

// As opções da chamada, com o `signal` trocado por um marcador.
function plain(init) {
  if (!init) {
    return init;
  }
  const { signal, ...rest } = init;
  return signal ? { ...rest, signal: signal instanceof AbortSignal && !signal.aborted ? "novo" : "outro" } : rest;
}

test.afterEach(() => {
  globalThis.fetch = realFetch;
});

const MARKET = { lowBRL: 120, medianBRL: 150, date: "2026-12-24" };
const carta = () => ({ name: "Pikachu", variant: "PT", game: "pokemon", set: "sv1", number: "025" });

test("G1091.1 um 502 tenta de novo 1 vez, com a pausa curta", async () => {
  const calls = fakeServer([502, MARKET]);
  const start = Date.now();
  const res = await fetchUpstream("http://servidor.teste/x", { next: { revalidate: 60 } });
  assert.equal(res.status, 200);
  assert.equal(calls.length, 2);
  assert.ok(Date.now() - start >= RETRY_DELAY_MS - 20);
  assert.ok(RETRY_DELAY_MS > 0 && RETRY_DELAY_MS <= 1000);
});

test("G1091.2 só 1 nova tentativa: dois 502 devolvem o 502", async () => {
  const calls = fakeServer([502, 502, MARKET]);
  const res = await fetchUpstream("http://servidor.teste/x", {});
  assert.equal(res.status, 502);
  assert.equal(calls.length, 2);
});

test("G1091.3 503 e erro de rede também tentam de novo; 200 e 404 não", async () => {
  let calls = fakeServer([503, MARKET]);
  assert.equal((await fetchUpstream("http://servidor.teste/x", {})).status, 200);
  assert.equal(calls.length, 2);

  calls = fakeServer(["rede", MARKET]);
  assert.equal((await fetchUpstream("http://servidor.teste/x", {})).status, 200);
  assert.equal(calls.length, 2);

  calls = fakeServer(["rede"]);
  assert.equal(await fetchUpstream("http://servidor.teste/x", {}), null);
  assert.equal(calls.length, 2);

  calls = fakeServer([404]);
  assert.equal((await fetchUpstream("http://servidor.teste/x", {})).status, 404);
  assert.equal(calls.length, 1);

  calls = fakeServer([MARKET]);
  assert.equal((await fetchUpstream("http://servidor.teste/x", {})).status, 200);
  assert.equal(calls.length, 1);
});

test("G1091.4 a nova tentativa usa as opções dela, sem no-store", async () => {
  const calls = fakeServer([502, MARKET]);
  await fetchUpstream("http://servidor.teste/x", { next: { revalidate: 3600 } }, { next: { revalidate: 10 } });
  assert.deepEqual(calls.map((c) => c.init), [
    { next: { revalidate: 3600 } },
    { next: { revalidate: 10 }, signal: "novo" },
  ]);

  const same = fakeServer([502, MARKET]);
  await fetchUpstream("http://servidor.teste/x", { next: { revalidate: 86400 } });
  assert.deepEqual(same[1].init, { next: { revalidate: 86400 }, signal: "novo" });
});

test("G1091.4b a nova tentativa chega ao servidor mesmo com a junção de consultas do Next", async () => {
  const calls = fakeServer([502, MARKET]);
  const res = await fetchUpstream("http://servidor.teste/x", { next: { revalidate: 3600 } });
  assert.equal(res.status, 200);
  assert.equal(calls.length, 2);
});

test("G1091.5 preço de mercado: o 502 do reinício não tira a linha", async () => {
  const calls = fakeServer([502, MARKET]);
  const rows = await loadMarket(carta());
  assert.deepEqual(rows, [{ language: "Português", ...MARKET }]);
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /^http:\/\/servidor\.teste\/api\/storefront\/market\?/);
  assert.equal(calls[1].url, calls[0].url);
});

test("G1091.6 preço de mercado: a falha pede 10 s, e a página sem a linha não fica 60 s", async () => {
  const calls = fakeServer([502, 502]);
  assert.deepEqual(await loadMarket(carta()), []);
  assert.equal(calls.length, 2);
  assert.equal(MARKET_REVALIDATE, 3600);
  assert.equal(MARKET_FAILURE_REVALIDATE, 10);
  assert.deepEqual(calls[0].init, { next: { revalidate: 3600 } });
  assert.deepEqual(calls[1].init, { next: { revalidate: 10 }, signal: "novo" });
  // 10 s fica abaixo dos 60 s da página da carta, então é ele que vale para ela.
  const { readFileSync } = await import("node:fs");
  const page = readFileSync(new URL("../app/carta/[slug]/page.tsx", import.meta.url), "utf8");
  const pageRevalidate = Number(page.match(/export const revalidate = (\d+);/)[1]);
  assert.ok(MARKET_FAILURE_REVALIDATE < pageRevalidate);
});

test("G1091.7 preço de mercado: sem 5xx, 1 consulta só, com 1 h", async () => {
  const calls = fakeServer([MARKET]);
  assert.equal((await loadMarket(carta())).length, 1);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].init, { next: { revalidate: 3600 } });

  const notFound = fakeServer([404]);
  assert.deepEqual(await loadMarket(carta()), []);
  assert.equal(notFound.length, 1);
});

test("G1091.8 arte da carta: o 502 tenta de novo; só um 404 tira a arte", async () => {
  const url = "/img?game=pokemon&set=sv1&number=025";
  let calls = fakeServer([502, 404]);
  assert.equal(await cardArtMissing(url), true);
  assert.equal(calls.length, 2);

  calls = fakeServer([502, 502]);
  assert.equal(await cardArtMissing(url), false);
  assert.equal(calls.length, 2);

  calls = fakeServer(["rede", "rede"]);
  assert.equal(await cardArtMissing(url), false);
  assert.equal(calls.length, 2);
});

test("G1091.9 /img: dois 502 dão 503 sem cache, e não 404", async () => {
  const calls = fakeServer([502, 502]);
  const res = await img(new Request("http://loja.teste/img?game=pokemon&set=sv1&number=025"));
  assert.equal(res.status, 503);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.equal(calls.length, 2);
  assert.equal(calls[1].url, "http://servidor.teste/api/card-image?game=pokemon&set=sv1&number=025");
});

test("G1091.10 /img: o 502 seguido da arte devolve a arte; o 404 segue 404", async () => {
  const art = await (await import("sharp")).default({
    create: { width: 4, height: 4, channels: 3, background: { r: 200, g: 0, b: 0 } },
  })
    .png()
    .toBuffer();
  let n = 0;
  globalThis.fetch = async () => {
    n += 1;
    return n === 1 ? new Response("bad gateway", { status: 502 }) : new Response(art, { status: 200 });
  };
  const ok = await img(new Request("http://loja.teste/img?game=pokemon&set=sv1&number=025"));
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("Content-Type"), "image/webp");
  assert.equal(n, 2);

  const calls = fakeServer([404]);
  const missing = await img(new Request("http://loja.teste/img?game=pokemon&set=sv1&number=999"));
  assert.equal(missing.status, 404);
  assert.equal(calls.length, 1);
});
