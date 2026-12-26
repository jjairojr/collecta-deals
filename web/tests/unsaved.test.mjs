import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error", optimizeDeps: { noDiscovery: true } });
after(() => vite.close());

const { changedFields, noteUnsaved, unsavedCount, unsavedLabel } = await vite.ssrLoadModule("/src/unsaved.ts");

test("G1258: cada formulário conta o seu, e a tela soma", () => {
  const compra = {};
  const item = {};
  const dropCompra = noteUnsaved(compra, 2);
  const dropItem = noteUnsaved(item, 1);
  assert.equal(unsavedCount(), 3);
  // Antes, o último a falar apagava a conta do outro.
  noteUnsaved(item, 0);
  assert.equal(unsavedCount(), 2, "o item salvo não zera a compra pela metade");
  dropCompra();
  assert.equal(unsavedCount(), 0);
  dropItem();
  assert.equal(unsavedCount(), 0);
  assert.equal(unsavedLabel(2), "2 mudanças sem salvar");
});

test("G1258: changedFields conta os campos que saíram do valor de abertura", () => {
  assert.equal(changedFields([["", ""], ["2026-12-26", "2026-12-26"]]), 0);
  assert.equal(changedFields([["Loja Exemplo", ""], ["2026-12-20", "2026-12-26"], ["", ""]]), 2);
  assert.equal(changedFields([["1", "1"], [2, 0]]), 1);
});

const page = readFileSync(new URL("../src/components/PurchasesPage.tsx", import.meta.url), "utf8");
const form = (name) => page.slice(page.indexOf(`function ${name}(`), page.indexOf("\nfunction ", page.indexOf(`function ${name}(`) + 1));

test("G1258: Nova compra e Novo item pedem confirmação antes de sair, como Anúncios", () => {
  assert.match(form("PurchaseForm"), /useUnsaved\(\s*changedFields\(\[\s*\[date, start\.date\],\s*\[store, start\.store\],\s*\[shipping, start\.shipping\],\s*\[notes, start\.notes\],/);
  const add = form("AddItemForm");
  assert.match(add, /useUnsaved\(\s*changedFields\(\[/);
  for (const field of ["query", "number", "name", "set", "variant", "buyBRL", "shipping", "refValue"]) {
    assert.match(add, new RegExp(`\\[${field}, ""\\]`), field);
  }
  assert.match(add, /\[qty, "1"\]/);
  assert.match(add, /\[files\.length, 0\]/);
});
