import assert from "node:assert/strict";
import { test } from "node:test";
import { ligaChanged, listingChanged, rowsAfterRead, savedRow, withWritten } from "../src/stockDraft.ts";

const card = (id, askBRL, more = {}) => ({ id, name: id, qty: 1, askBRL, listed: true, ...more });
const sent = (id, askBRL) => ({ id, askBRL, listed: true, imageURL: "", featured: false, cardBRL: 0, shipsFrom: "" });
const rowsOf = (trades) => Object.fromEntries(trades.map((t) => [t.id, savedRow(t)]));
const unsaved = (trades, rows) =>
  trades.filter((t) => listingChanged(t, rows[t.id]) || ligaChanged(t, rows[t.id])).map((t) => t.id);

test("preço digitado durante o Salvar continua no campo, conta 1 mudança e o segundo Salvar grava", () => {
  let trades = [card("a", 10), card("b", 20)];
  let rows = rowsOf(trades);
  rows.a = { ...rows.a, askBRL: 12 };
  // O Salvar mandou a = 12. Antes de ele responder, a pessoa muda a e b.
  rows = { ...rows, a: { ...rows.a, askBRL: 15 }, b: { ...rows.b, askBRL: 25 } };
  trades = withWritten(trades, [sent("a", 12)]);
  assert.deepEqual(unsaved(trades, rows), ["a", "b"]);

  const server = [card("a", 12), card("b", 20)];
  rows = rowsAfterRead(server, trades, rows);
  assert.equal(rows.a.askBRL, 15);
  assert.equal(rows.b.askBRL, 25);
  assert.deepEqual(unsaved(server, rows), ["a", "b"]);

  trades = withWritten(server, [sent("a", 15), sent("b", 25)]);
  assert.deepEqual(unsaved(trades, rows), []);
});

test("sem digitar durante o Salvar, nada fica pendente e vale o que o servidor devolveu", () => {
  let trades = [card("a", 10)];
  const rows = { a: { ...savedRow(trades[0]), askBRL: 12 } };
  trades = withWritten(trades, [sent("a", 12)]);
  assert.deepEqual(unsaved(trades, rows), []);
  assert.equal(rowsAfterRead([card("a", 12.5)], trades, rows).a.askBRL, 12.5);
});

test("preços salvos e Liga recusada: só a Liga continua pendente", () => {
  let trades = [card("a", 10), card("b", 20)];
  const rows = rowsOf(trades);
  rows.a = { ...rows.a, askBRL: 12 };
  rows.b = { ...rows.b, ligaListed: true };
  trades = withWritten(trades, [sent("a", 12)]);
  assert.deepEqual(unsaved(trades, rows), ["b"]);
});

test("texto que não dá para ler, digitado durante o Salvar, não some", () => {
  const trades = withWritten([card("a", 10)], [sent("a", 12)]);
  const rows = { a: { ...savedRow(trades[0]), askBRL: Number.NaN, askText: "12,," } };
  assert.equal(rowsAfterRead([card("a", 12)], trades, rows).a.askText, "12,,");
});

test("item vendido ou novo: o vendido sai e o novo mostra o gravado", () => {
  const before = [card("a", 10)];
  const rows = { a: { ...savedRow(before[0]), askBRL: 11 } };
  const next = rowsAfterRead([card("a", 10, { realized: true }), card("novo", 7)], before, rows);
  assert.deepEqual(Object.keys(next), ["novo"]);
  assert.equal(next.novo.askBRL, 7);
});
