import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// G894 (gaps.md, Dash 21/12): a cada deploy o servidor fica fora 15 a 22 s e o proxy
// responde 502. O mercado da carta e a vitrine não repetiam e sumiam da página (194×
// prateleira de mercado e 16× vitrine vazia em 24 h). Agora repetem em 502/503/504 com
// as mesmas tentativas e esperas do catálogo (lib/catalog.ts).

const API = "https://api.exemplo.test";
process.env.STOREFRONT_API = API;

const { RETRY_DELAYS_MS, RETRY_STATUSES } = await import("@/lib/api-retry");
const { loadMarket } = await import("@/lib/market");
const { loadVitrine } = await import("@/lib/vitrine");
const { loadCatalog } = await import("@/lib/catalog");

const CARD = { game: "pokemon", set: "sv1", number: "25", name: "Pikachu", variant: "PT", slug: "pikachu" };
const MARKET_OK = { lowBRL: 10, medianBRL: 12, date: "2026-12-21" };
const ESPERAS = [2000, 5000, 10000, 20000];

/** Troca fetch e setTimeout: cada chamada recebe a próxima resposta da fila; esperar não demora. */
function fakeServer(answers) {
  const calls = [];
  const delays = [];
  const realFetch = globalThis.fetch;
  const realTimeout = globalThis.setTimeout;
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    const next =
      typeof answers === "function" ? answers(String(url), calls) : answers[Math.min(calls.length - 1, answers.length - 1)];
    if (next instanceof Error) {
      throw next;
    }
    const [status, body] = next;
    return new Response(body === undefined ? "erro" : JSON.stringify(body), { status });
  };
  globalThis.setTimeout = (fn, ms) => {
    delays.push(ms);
    fn();
    return 0;
  };
  return {
    calls,
    delays,
    restore() {
      globalThis.fetch = realFetch;
      globalThis.setTimeout = realTimeout;
    },
  };
}

async function withServer(answers, run) {
  const s = fakeServer(answers);
  try {
    const out = await run();
    return { out, calls: s.calls, delays: s.delays };
  } finally {
    s.restore();
  }
}

test("as tentativas e esperas são as do catálogo: 502/503/504, 2 s, 5 s, 10 s e 20 s", () => {
  assert.deepEqual([...RETRY_STATUSES].sort(), [502, 503, 504]);
  assert.deepEqual(RETRY_DELAYS_MS, ESPERAS);
  const catalog = readFileSync(fileURLToPath(new URL("../lib/catalog.ts", import.meta.url)), "utf8");
  assert.match(catalog, /import \{ RETRY_DELAYS_MS, RETRY_STATUSES \} from "@\/lib\/api-retry";/);
  assert.doesNotMatch(catalog, /const RETRY_(STATUSES|DELAYS_MS)\s*=/, "o catálogo não tem cópia própria");
});

test("mercado: 502 duas vezes e depois 200 mostra a linha, com 2 s e 5 s de espera", async () => {
  const { out, calls, delays } = await withServer([[502], [502], [200, MARKET_OK]], () => loadMarket(CARD));
  assert.deepEqual(out, [{ language: "Português", ...MARKET_OK }]);
  assert.equal(calls.length, 3);
  assert.deepEqual(delays, [2000, 5000]);
  for (const c of calls) {
    assert.equal(c.url, `${API}/api/storefront/market?game=pokemon&set=sv1&number=25&lang=8`);
    assert.deepEqual(c.init, { next: { revalidate: 3600 } });
  }
});

test("mercado: 503 e 504 também repetem", async () => {
  const { out, calls, delays } = await withServer([[503], [504], [200, MARKET_OK]], () => loadMarket(CARD));
  assert.equal(out.length, 1);
  assert.equal(calls.length, 3);
  assert.deepEqual(delays, [2000, 5000]);
});

test("mercado: 502 sempre desiste depois de 5 chamadas e 37 s, sem a linha", async () => {
  const { out, calls, delays } = await withServer([[502]], () => loadMarket(CARD));
  assert.deepEqual(out, []);
  assert.equal(calls.length, 5);
  assert.deepEqual(delays, ESPERAS);
});

test("mercado: 404, 500 e erro de rede vão uma vez só, como antes", async () => {
  for (const answer of [[404], [500], new Error("rede")]) {
    const { out, calls, delays } = await withServer([answer], () => loadMarket(CARD));
    assert.deepEqual(out, []);
    assert.equal(calls.length, 1);
    assert.deepEqual(delays, []);
  }
});

test("mercado: carta sem idioma marcado repete cada idioma por conta própria", async () => {
  const card = { ...CARD, variant: undefined };
  // Cada idioma pega 502 na 1ª chamada dele e 200 na 2ª.
  const firstOfUrl = (url, calls) => (calls.filter((c) => c.url === url).length === 1 ? [502] : [200, MARKET_OK]);
  const { out, calls } = await withServer(firstOfUrl, () => loadMarket(card));
  assert.deepEqual(out.map((r) => r.language), ["Português", "Inglês"]);
  assert.equal(calls.length, 4);
});

test("vitrine: 502 e depois 200 mostra a faixa, com 2 s de espera", async () => {
  const { out, calls, delays } = await withServer([[502], [200, { phrases: ["Frete grátis"] }]], () => loadVitrine());
  assert.deepEqual(out.phrases, ["Frete grátis"]);
  assert.equal(calls.length, 2);
  assert.deepEqual(delays, [2000]);
  for (const c of calls) {
    assert.equal(c.url, `${API}/api/storefront/vitrine`);
    assert.deepEqual(c.init, { next: { revalidate: 60 } });
  }
});

test("vitrine: 503, 504 e 502 seguidos e depois 200 ainda mostram a vitrine", async () => {
  const { out, calls, delays } = await withServer(
    [[503], [504], [502], [200, { phrases: ["Natal"] }]],
    () => loadVitrine(),
  );
  assert.deepEqual(out.phrases, ["Natal"]);
  assert.equal(calls.length, 4);
  assert.deepEqual(delays, [2000, 5000, 10000]);
});

test("vitrine: 502 sempre desiste depois de 5 chamadas e fica vazia, sem erro", async () => {
  const { out, calls, delays } = await withServer([[502]], () => loadVitrine());
  assert.deepEqual(out, { phrases: [] });
  assert.equal(calls.length, 5);
  assert.deepEqual(delays, ESPERAS);
});

test("vitrine: 404, 500 e erro de rede vão uma vez só e ficam vazias", async () => {
  for (const answer of [[404], [500], new Error("rede")]) {
    const { out, calls, delays } = await withServer([answer], () => loadVitrine());
    assert.deepEqual(out, { phrases: [] });
    assert.equal(calls.length, 1);
    assert.deepEqual(delays, []);
  }
});

test("catálogo segue igual: 502 repete com as mesmas esperas e, sem resposta boa, dá erro", async () => {
  const ok = await withServer([[502], [200, { items: [] }]], () => loadCatalog());
  assert.equal(ok.calls.length, 2);
  assert.deepEqual(ok.delays, [2000]);
  assert.equal(ok.calls[0].url, `${API}/api/storefront`);
  const fail = fakeServer([[502]]);
  try {
    await assert.rejects(loadCatalog(), /storefront api 502/);
    assert.equal(fail.calls.length, 5);
    assert.deepEqual(fail.delays, ESPERAS);
  } finally {
    fail.restore();
  }
});
