import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { COST_SAVED_MAX, COST_SAVED_MS, addCostSaved, costSavedNote, dropCostSaved } = await vite.ssrLoadModule("/src/costNote.ts");
const { itemTraits } = await vite.ssrLoadModule("/src/itemLabel.ts");

const plain = (s) => s.replace(/[\u00a0\u202f]/g, " ");

// O mesmo caminho do CostInput: o aviso leva os traços do item salvo.
const noteFor = (item, unitBRL) => plain(costSavedNote({ id: item.id, name: item.name, traits: itemTraits(item), unitBRL }));

test("custo salvo diz o item, a variante e o valor por unidade", () => {
  const item = { id: "t1", name: "Annihilape", number: "041", set: "PBL", variant: "Reverse Foil EN" };
  assert.equal(noteFor(item, 890), "Custo salvo: Annihilape (041 · PBL · Reverse Foil · Inglês), R$ 890,00 por unidade.");
});

test("mesmo nome e número, normal e Reverse Foil: textos diferentes", () => {
  const normal = { id: "n", name: "Annihilape", number: "041", set: "PBL", variant: "EN" };
  const reverse = { ...normal, id: "r", variant: "Reverse Foil EN" };
  assert.notEqual(noteFor(normal, 890), noteFor(reverse, 890));
  assert.match(noteFor(reverse, 890), /Reverse Foil/);
  assert.doesNotMatch(noteFor(normal, 890), /Reverse Foil/);
});

test("sem variante, como antes: só número e coleção", () => {
  assert.equal(noteFor({ id: "t0", name: "Annihilape", number: "041", set: "PBL" }, 890), "Custo salvo: Annihilape (041 · PBL), R$ 890,00 por unidade.");
});

test("sem traços, só o nome", () => {
  assert.equal(plain(costSavedNote({ id: "t2", name: "Sleeve (exemplo)", unitBRL: 12.5 })), "Custo salvo: Sleeve (exemplo), R$ 12,50 por unidade.");
  assert.equal(plain(costSavedNote({ id: "t3", name: "Carta", traits: "", unitBRL: 1 })), "Custo salvo: Carta, R$ 1,00 por unidade.");
});

test("a linha verde fica 8 s", () => {
  assert.equal(COST_SAVED_MS, 8000);
});

const c = (id, at) => ({ id, name: `Carta ${id}`, unitBRL: 10, at });
const ids = (list) => list.map((s) => s.id).join(",");

test("2 custos em menos de 8 s: 2 avisos, o mais novo embaixo", () => {
  const list = addCostSaved(addCostSaved([], c("a", 1)), c("b", 2));
  assert.equal(ids(list), "a,b");
});

test("Desfazer do primeiro tira só o aviso do primeiro", () => {
  const list = [c("a", 1), c("b", 2)];
  assert.equal(ids(dropCostSaved(list, "a")), "b");
  assert.equal(ids(list), "a,b", "a lista antiga não muda");
});

test("no máximo 3: o 4º custo tira o aviso mais velho", () => {
  assert.equal(COST_SAVED_MAX, 3);
  let list = [];
  for (const [i, id] of ["a", "b", "c", "d"].entries()) {
    list = addCostSaved(list, c(id, i));
  }
  assert.equal(ids(list), "b,c,d");
});

test("o mesmo item salvo de novo troca o aviso dele, sem somar outro", () => {
  const list = addCostSaved([c("a", 1), c("b", 2)], { ...c("a", 3), unitBRL: 20 });
  assert.equal(ids(list), "b,a");
  assert.equal(list[1].unitBRL, 20);
  assert.equal(list[1].at, 3);
});
