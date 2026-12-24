// G1070: a coleção com menos de 2 produtos redireciona para a lista do jogo e levava só o
// caminho. O ?nao-medir=1, o utm e o gclid se perdiam. Sem rede: o fetch é de mentira.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

await import("./hooks.mjs");
const { NextRequest } = await import("next/server.js");
const { middleware, config } = await import("../middleware.ts");
const { OPT_OUT_PARAM } = await import("../lib/measure.ts");
const { ORIGIN_PARAMS } = await import("../lib/visit-origin.ts");

const HOST = "https://www.collectatcg.com.br";
const real = globalThis.fetch;

/** Roda o middleware com um fetch de mentira que responde `reply` e guarda as chamadas. */
async function run(path, reply, init = {}) {
  const calls = [];
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), opts });
    if (reply instanceof Error) throw reply;
    return new Response(null, reply);
  };
  try {
    const res = await middleware(new NextRequest(`${HOST}${path}`, init));
    const to = res.headers.get("location");
    return { status: to ? res.status : 200, to: to ? to.replace(HOST, "") : null, calls };
  } finally {
    globalThis.fetch = real;
  }
}

const THIN = { status: 307, headers: { location: "/selado/pokemon" } };

test("G1070.1: a coleção pequena manda para a lista com a query inteira, no mesmo 307", async () => {
  const r = await run("/selado/pokemon/caos-ascendente?nao-medir=1", THIN);
  assert.deepEqual([r.status, r.to], [307, "/selado/pokemon?nao-medir=1"]);
  const u = await run("/selado/pokemon/caos-ascendente?utm_source=ig&utm_campaign=natal%20%C3%A9&gclid=abc&cond=NM", THIN);
  assert.deepEqual([u.status, u.to], [307, "/selado/pokemon?utm_source=ig&utm_campaign=natal+%C3%A9&gclid=abc&cond=NM"]);
  const p = await run("/selado/onepiece/starter-decks-st31-st36?fbclid=x1&nao-medir=1", {
    status: 307,
    headers: { location: `${HOST}/selado/onepiece` },
  });
  assert.deepEqual([p.status, p.to], [307, "/selado/onepiece?fbclid=x1&nao-medir=1"]);
  // Na 1ª visita o Next repete o location, e o fetch junta os dois com vírgula.
  const h = new Headers();
  h.append("location", "/selado/pokemon");
  h.append("location", "/selado/pokemon");
  const c = await run("/selado/pokemon/reinado-delta?nao-medir=1", { status: 307, headers: h });
  assert.deepEqual([c.status, c.to], [307, "/selado/pokemon?nao-medir=1"]);
});

test("G1070.2: a pergunta à página é um HEAD sem a query, sem seguir o redirect e com o cookie da visita", async () => {
  const r = await run("/selado/pokemon/caos-ascendente?nao-medir=1&utm_source=x", THIN, {
    headers: { cookie: "a=1" },
  });
  assert.equal(r.calls.length, 1);
  assert.equal(r.calls[0].url, `${HOST}/selado/pokemon/caos-ascendente`);
  assert.equal(r.calls[0].opts.method, "HEAD");
  assert.equal(r.calls[0].opts.redirect, "manual");
  assert.equal(r.calls[0].opts.headers.cookie, "a=1");
  const n = await run("/selado/pokemon/caos-ascendente?nao-medir=1", THIN);
  assert.deepEqual(n.calls[0].opts.headers, {});
});

test("G1070.3: coleção que abre, 404, erro ou destino estranho seguem como antes", async () => {
  const path = "/selado/pokemon/mega-forcas?nao-medir=1";
  for (const reply of [
    { status: 200 },
    { status: 404 },
    { status: 500 },
    { status: 307 },
    { status: 301, headers: { location: "/selado/pokemon" } },
    { status: 307, headers: { location: "https://outro.site/selado/pokemon" } },
    { status: 307, headers: { location: "/carrinho" } },
    new Error("fora do ar"),
  ]) {
    const r = await run(path, reply);
    assert.deepEqual([r.status, r.to], [200, null], JSON.stringify(reply) || String(reply));
  }
  const post = await run(path, THIN, { method: "POST" });
  assert.deepEqual([post.status, post.to, post.calls.length], [200, null, 0]);
});

test("G1070.4: o 308 da página passa igual, e a query do destino não se repete", async () => {
  const r = await run("/selado/pokemon/caos-ascendente?nao-medir=1", {
    status: 308,
    headers: { location: "/selado/pokemon" },
  });
  assert.deepEqual([r.status, r.to], [308, "/selado/pokemon?nao-medir=1"]);
  const d = await run("/selado/pokemon/caos-ascendente?nao-medir=1&cond=NM&cond=LP", {
    status: 307,
    headers: { location: "/selado/pokemon?nao-medir=0" },
  });
  assert.deepEqual([d.status, d.to], [307, "/selado/pokemon?nao-medir=0&cond=NM&cond=LP"]);
});

test("G1070.5: o middleware só roda na coleção com a chave da medição ou da origem, e o ?jogo= segue igual", async () => {
  const col = config.matcher.filter((m) => m.source === "/selado/:slug/:colecao");
  assert.deepEqual(
    col.map((m) => m.has.map((h) => `${h.type}:${h.key}`).join()).sort(),
    [OPT_OUT_PARAM, ...Object.keys(ORIGIN_PARAMS)].map((k) => `query:${k}`).sort(),
  );
  assert.equal(config.matcher.length, col.length + 2);
  const r = await run("/selado?jogo=pokemon&nao-medir=1", THIN);
  assert.deepEqual([r.status, r.to, r.calls.length], [308, "/selado/pokemon?nao-medir=1", 0]);
  // A página da coleção segue estática: ela não lê a query, e o redirect dela segue o mesmo.
  const page = readFileSync(new URL("../app/selado/[slug]/[colecao]/page.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(page, /searchParams|headers\(\)|cookies\(\)|force-dynamic/);
  assert.match(page, /redirect\(`\/selado\/\$\{slug\}`\)/);
});
