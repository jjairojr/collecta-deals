import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { STOCK_ROW } = await vite.ssrLoadModule("/src/components/StockPage.tsx");

test("linha de Anúncios fica por cima a partir de 768: o preço cresce e os vizinhos não descem (lote 146)", () => {
  const cls = STOCK_ROW.split(/\s+/);
  assert.ok(cls.includes("md:[&>td]:align-top"));
  // Nada de alinhamento por cima sem o md: o cartão abaixo de 768 segue como está.
  assert.ok(!cls.some((c) => c === "[&>td]:align-top" || c === "align-top"));
  for (const c of ["max-md:grid", "max-md:items-start", "max-md:grid-cols-[44px_minmax(0,1fr)_auto]", "max-md:p-3"]) {
    assert.ok(cls.includes(c), c);
  }
});
