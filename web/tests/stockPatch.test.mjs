import assert from "node:assert/strict";
import { test } from "node:test";
import { readMoney } from "../src/money.ts";
import { hasWords, plain, searchWords, finds } from "../src/search.ts";
import { listingChanged, patchRow, savedRow } from "../src/stockDraft.ts";

const card = (id, askBRL, more = {}) => ({ id, name: id, number: "1", qty: 1, askBRL, listed: true, ...more });

// O que o campo de preço manda para a linha, como o PriceInput faz.
const typed = (text) => {
  const r = readMoney(text);
  return { askBRL: r.kind === "ok" ? r.value : r.kind === "empty" ? 0 : Number.NaN, askText: text };
};

// O item que o Salvar manda para uma linha, como a tela monta hoje.
const sent = (t, r) => ({
  id: t.id,
  askBRL: r?.askBRL ?? 0,
  listed: Boolean(r?.listed),
  imageURL: r?.imageURL ?? "",
  featured: Boolean(r?.featured),
  cardBRL: r?.cardBRL ?? 0,
  shipsFrom: r?.shipsFrom ?? "",
});

// A conta de antes do G1232, escrita dentro da tela.
const before = (prev, id, next) => ({ ...prev, [id]: { ...prev[id], ...next } });

test("editar o preço de uma linha salva o mesmo valor de hoje e só aquela linha (G1232)", () => {
  const trades = [card("a", 10), card("b", 20, { imageURL: "x.jpg", cardBRL: 22 }), card("c", 30)];
  let rows = Object.fromEntries(trades.map((t) => [t.id, savedRow(t)]));
  let old = rows;
  for (const text of ["1", "12", "12,", "12,5", "12,50"]) {
    rows = patchRow(rows, "b", typed(text));
    old = before(old, "b", typed(text));
  }
  assert.deepEqual(rows, old);

  const toWrite = trades.filter((t) => listingChanged(t, rows[t.id]));
  assert.deepEqual(
    toWrite.map((t) => sent(t, rows[t.id])),
    [{ id: "b", askBRL: 12.5, listed: true, imageURL: "x.jpg", featured: false, cardBRL: 22, shipsFrom: "" }],
  );
});

test("as linhas que não mudaram ficam com o mesmo objeto, para a linha memorizada não redesenhar", () => {
  const trades = [card("a", 10), card("b", 20)];
  const rows = Object.fromEntries(trades.map((t) => [t.id, savedRow(t)]));
  const next = patchRow(rows, "b", typed("25"));
  assert.notEqual(next, rows);
  assert.equal(next.a, rows.a);
  assert.notEqual(next.b, rows.b);
  assert.equal(next.b.askBRL, 25);
  assert.equal(rows.b.askBRL, 20);
});

test("texto que não dá para entender continua NaN, e o Salvar continua barrado", () => {
  const rows = patchRow({ a: savedRow(card("a", 10)) }, "a", typed("12,5,0"));
  assert.ok(Number.isNaN(rows.a.askBRL));
  assert.equal(rows.a.askText, "12,5,0");
});

test("busca com o texto pronto acha o mesmo que finds", () => {
  const texts = ["Pikachu ex 025 Loja Exemplo", "Charizard VMAX 020", "Mewtwo", "Ômanyte 138"];
  for (const q of ["", "pika", "PIKA 025", "omanyte", "char  vmax", "mew two", "zzz", "Ôman"]) {
    const words = searchWords(q);
    for (const text of texts) {
      assert.equal(hasWords(plain(text), words), finds(text, q), `${text} / ${q}`);
    }
  }
});
