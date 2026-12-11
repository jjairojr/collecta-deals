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
