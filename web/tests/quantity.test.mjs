import assert from "node:assert/strict";
import { test } from "node:test";
import { qtyOf, readQty, unitsToSell } from "../src/quantity.ts";

const ok = (text, value, dotted = false) => assert.deepEqual(readQty(text), { kind: "ok", value, dotted }, text);

test("número inteiro vale, e 1.000 é mil", () => {
  ok("1", 1);
  ok(" 12 ", 12);
  ok("1000", 1000);
  ok("1.000", 1000, true);
  ok("12.500", 12500, true);
  ok("1.000.000", 1000000, true);
});

test("tecla a tecla, 1.000 passa por aviso, nunca por outro número", () => {
  assert.deepEqual(
    ["1", "1.", "1.0", "1.00", "1.000"].map((t) => (readQty(t).kind === "ok" ? readQty(t).value : "aviso")),
    [1, "aviso", "aviso", "aviso", 1000],
  );
});

test("vazia, com letra, zero, quebrada ou negativa não vira 1", () => {
  for (const text of ["", "  ", "abc", "2x", "0", "000", "0.000", "1,5", "1.5", "1.00", "-3", "−3", "1e3", "1 000", "Infinity"]) {
    assert.equal(readQty(text).kind, "bad", JSON.stringify(text));
    assert.throws(() => qtyOf(text), /^Error: Quantidade: /, JSON.stringify(text));
  }
});

test("campo que ninguém mexeu devolve o gravado; mexeu, vale a regra", () => {
  assert.equal(qtyOf("0", 0), 0);
  assert.equal(qtyOf("-2", -2), -2);
  assert.equal(qtyOf("3", -2), 3);
  assert.throws(() => qtyOf("", 4), /Quantidade: Escreva quantas unidades/);
});

test("dar baixa: quantidade que não vale não tira nada do estoque", () => {
  for (const text of ["", " ", "abc", "2x", "0", "-3", "1,5", "1."]) {
    assert.equal(unitsToSell(text, 20), null, JSON.stringify(text));
  }
});

test("dar baixa: sai o que foi digitado, no máximo o que há no lote", () => {
  assert.equal(unitsToSell("1", 20), 1);
  assert.equal(unitsToSell("20", 20), 20);
  assert.equal(unitsToSell("21", 20), 20);
  assert.equal(unitsToSell("1.000", 20), 20);
  assert.equal(unitsToSell("1.000", 2500), 1000);
});
