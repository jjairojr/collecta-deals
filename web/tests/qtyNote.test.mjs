import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { QtyInput } = await vite.ssrLoadModule("/src/components/ui/qty-input.tsx");
const field = (value, props = {}) => renderToStaticMarkup(h(QtyInput, { value, onChange: () => {}, ...props }));
const slot = /<span class="flex min-h-\[22px\] flex-col">/;

test("campo Un. em grade guarda o lugar do aviso, com aviso ou sem (lote 146)", () => {
  for (const value of ["1", "", "1,5", "1.000"]) {
    assert.match(field(value, { reserveNote: true }), slot, value);
    assert.doesNotMatch(field(value), slot, value);
  }
  assert.doesNotMatch(field("1", { reserveNote: true }), /money-note/);
  assert.match(field("", { reserveNote: true }), /min-h-\[22px\] flex-col"><span role="alert"[^>]*>Escreva quantas unidades\.</);
  assert.match(field("1.000", { reserveNote: true }), /min-h-\[22px\] flex-col"><span role="status"[^>]*>Vale 1\.000 unidades</);
  // O campo e a leitura não mudam: o mesmo input, o mesmo aviso.
  assert.equal(field("1,5", { reserveNote: true }).replace(slot, "").replace(/<\/span>$/, ""), field("1,5"));
});

test("só o item avulso e o editar item guardam o lugar; venda e abrir caixa ficam como estão", () => {
  const src = readFileSync(new URL("../src/components/PurchasesPage.tsx", import.meta.url), "utf8");
  const uses = src.match(/<QtyInput[^>]*\/>/g);
  assert.deepEqual(
    uses.map((u) => u.includes("reserveNote")),
    [true, false, true],
  );
  assert.ok(uses[0].includes("saved={item.qty}"), "editar item");
  assert.ok(uses[1].includes("max={most}"), "venda");
  const pack = readFileSync(new URL("../src/components/OpenPackForm.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(pack, /reserveNote/);
});
