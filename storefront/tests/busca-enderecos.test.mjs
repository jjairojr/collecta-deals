import test from "node:test";
import assert from "node:assert/strict";

test("/search e /singles?q= levam à busca", async () => {
  const { default: config } = await import("../next.config.mjs");
  const list = await config.redirects();
  const search = list.find((r) => r.source === "/search");
  const old = list.find((r) => r.source === "/singles");
  assert.equal(search.destination, "/buscar");
  assert.equal(old.destination, "/buscar");
  assert.deepEqual(old.has.map((h) => h.key), ["q"]);
});

test("?jogo= leva à página do jogo, sem repetir o jogo no endereço, e /singles e /selado ficam estáticas (G388)", async () => {
  await import("./hooks.mjs");
  const { readFileSync } = await import("node:fs");
  const { NextRequest } = await import("next/server.js");
  const { GAME_IDS } = await import("../lib/games.ts");
  const { middleware, config: mw } = await import("../middleware.ts");
  const { default: config } = await import("../next.config.mjs");
  const list = await config.redirects();
  const go = (path) => {
    const res = middleware(new NextRequest(`https://www.collectatcg.com.br${path}`));
    const to = res.headers.get("location");
    return to ? [res.status, to.replace("https://www.collectatcg.com.br", "")] : [200, null];
  };
  for (const base of ["/singles", "/selado"]) {
    // QA (11/12): ia para /singles/pokemon?jogo=pokemon&cond=NM&utm_source=x.
    assert.deepEqual(go(`${base}?jogo=pokemon&cond=NM&utm_source=x`), [308, `${base}/pokemon?cond=NM&utm_source=x`]);
    assert.deepEqual(go(`${base}?utm_source=x&jogo=onepiece`), [308, `${base}/onepiece?utm_source=x`]);
    for (const id of GAME_IDS) {
      assert.deepEqual(go(`${base}?jogo=${id}`), [308, `${base}/${id}`]);
    }
    for (const other of ["todos", "pokemon,onepiece", "magic", "", "toString", "constructor"]) {
      assert.deepEqual(go(`${base}?jogo=${encodeURIComponent(other)}&cond=NM`), [200, null], other);
    }
    // Só roda com ?jogo=, e o next.config não tem mais a regra que repetia o jogo.
    assert.ok(mw.matcher.some((m) => m.source === base && m.has?.[0]?.key === "jogo"));
    assert.ok(!list.some((r) => r.source === base && r.has?.some((h) => h.key === "jogo")));
    const page = readFileSync(new URL(`..${"/app" + base}/page.tsx`, import.meta.url), "utf8");
    assert.doesNotMatch(page, /searchParams|permanentRedirect/);
  }
  // A busca (?q=) continua vindo antes, pelo next.config: /singles?q=x&jogo=pokemon vai para /buscar.
  assert.ok(list.some((r) => r.source === "/singles" && r.destination === "/buscar" && r.has?.[0]?.key === "q"));
});

test("/busca leva a /buscar com o termo (G822)", async () => {
  const { default: config } = await import("../next.config.mjs");
  const list = await config.redirects();
  const busca = list.filter((r) => r.source === "/busca");
  assert.equal(busca.length, 1);
  assert.equal(busca[0].destination, "/buscar");
  assert.equal(busca[0].permanent, true);
  // Sem "has" nem query no destino: o Next leva o ?q= e o resto junto.
  assert.equal(busca[0].has, undefined);
  assert.doesNotMatch(busca[0].destination, /\?/);
});
