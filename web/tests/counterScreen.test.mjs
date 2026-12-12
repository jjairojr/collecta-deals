import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { firstTab, isNarrow, NARROW } = await vite.ssrLoadModule("/src/counterScreen.ts");

test("no celular Estoque e Compras abre em Itens; no computador, em Compras (lote 152)", () => {
  assert.equal(firstTab(true), "items");
  assert.equal(firstTab(false), "orders");
  // A mesma quebra do sm do Tailwind: 639 é celular, 640 já não.
  assert.equal(NARROW, "(max-width: 639px)");
  // Sem janela (servidor, teste), segue como computador.
  assert.equal(isNarrow(), false);
});
