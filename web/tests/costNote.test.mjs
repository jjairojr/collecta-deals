import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { COST_SAVED_MS, costSavedNote } = await vite.ssrLoadModule("/src/costNote.ts");

const plain = (s) => s.replace(/ /g, " ");

test("custo salvo diz o item, número e coleção, e o valor por unidade", () => {
  const note = costSavedNote({ id: "t1", name: "Annihilape", number: "041", set: "PBL", unitBRL: 890 });
  assert.equal(plain(note), "Custo salvo: Annihilape (041 · PBL), R$ 890,00 por unidade.");
});

test("sem número nem coleção, só o nome", () => {
  assert.equal(plain(costSavedNote({ id: "t2", name: "Sleeve (exemplo)", unitBRL: 12.5 })), "Custo salvo: Sleeve (exemplo), R$ 12,50 por unidade.");
  assert.equal(plain(costSavedNote({ id: "t3", name: "Carta", number: "", set: "OP01", unitBRL: 1 })), "Custo salvo: Carta (OP01), R$ 1,00 por unidade.");
});

test("a linha verde fica 8 s", () => {
  assert.equal(COST_SAVED_MS, 8000);
});
