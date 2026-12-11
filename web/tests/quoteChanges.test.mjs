import assert from "node:assert/strict";
import { test } from "node:test";
import { quoteChanges } from "../src/quoteChanges.ts";

const saved = {
  name: "Lote",
  pct: 60,
  market: "tcg",
  items: [
    { number: "OP01-001", name: "Zoro", set: "OP01", qty: 1, unitBRL: 100 },
    { number: "OP01-002", name: "Law", set: "OP01", qty: 2, unitBRL: 50, pct: 70 },
  ],
};
const change = (fn) => {
  const now = structuredClone(saved);
  fn(now);
  return quoteChanges(saved, now);
};

test("sem mexer, nenhuma mudança, mesmo quando a tela completa os links", () => {
  assert.equal(change(() => {}), 0);
  assert.equal(change((q) => Object.assign(q.items[0], { ligaUrl: "x", productID: 7, pct: 0 })), 0);
});

test("cada campo e cada carta mudada conta uma vez", () => {
  assert.equal(change((q) => (q.name = "Outro")), 1);
  assert.equal(change((q) => (q.pct = 62.5)), 1);
  assert.equal(change((q) => (q.market = "liga")), 1);
  assert.equal(change((q) => Object.assign(q.items[0], { qty: 3, unitBRL: 90 })), 1);
  assert.equal(change((q) => (q.items[1].pct = 0)), 1);
});

test("carta nova, carta tirada e valor que não dá para ler contam", () => {
  assert.equal(change((q) => q.items.push({ number: "", name: "Booster", set: "", qty: 1, unitBRL: 10 })), 1);
  assert.equal(change((q) => q.items.shift()), 1);
  assert.equal(change((q) => (q.items[0].unitBRL = Number.NaN)), 1);
});
