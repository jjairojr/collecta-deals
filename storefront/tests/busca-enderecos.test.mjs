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

test("?jogo= leva à página do jogo pelo next.config, e /singles e /selado ficam estáticas (G388)", async () => {
  await import("./hooks.mjs");
  const { readFileSync } = await import("node:fs");
  const { GAME_IDS } = await import("../lib/games.ts");
  const { default: config } = await import("../next.config.mjs");
  const list = await config.redirects();
  for (const [base, dest] of [["/singles", "/singles/:jogo"], ["/selado", "/selado/:jogo"]]) {
    const rule = list.find((r) => r.source === base && r.has?.[0]?.key === "jogo");
    assert.equal(rule.destination, dest);
    assert.equal(rule.permanent, true);
    const value = new RegExp(`^${rule.has[0].value}$`);
    for (const id of GAME_IDS) {
      assert.match(id, value);
    }
    for (const other of ["todos", "pokemon,onepiece", "magic", ""]) {
      assert.doesNotMatch(other, value);
    }
    const page = readFileSync(new URL(`..${"/app" + base}/page.tsx`, import.meta.url), "utf8");
    assert.doesNotMatch(page, /searchParams|permanentRedirect/);
  }
  // A busca (?q=) continua vindo antes: /singles?q=x&jogo=pokemon vai para /buscar.
  const order = list.map((r) => `${r.source} ${r.has?.[0]?.key ?? ""}`);
  assert.ok(order.indexOf("/singles q") < order.indexOf("/singles jogo"));
});
