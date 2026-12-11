import assert from "node:assert/strict";
import { test } from "node:test";
import { blendedPercent, percentText, readPercent } from "../src/percent.ts";

test("vírgula e ponto valem a mesma porcentagem", () => {
  for (const [text, value] of [["62,5", 62.5], ["62.5", 62.5], ["60", 60], ["100", 100], [" 62,5 % ", 62.5], ["7,25", 7.25]]) {
    assert.deepEqual(readPercent(text), { kind: "ok", value });
  }
});

test("tecla a tecla, 62.5 passa por 62, nunca por 5", () => {
  const typed = ["6", "62", "62.", "62.5"].map((t) => readPercent(t).value);
  assert.deepEqual(typed, [6, 62, 62, 62.5]);
});

test("o que não é porcentagem avisa, nunca vira zero", () => {
  for (const text of ["-5", "6,2,5", "abc", "1.250,00", ",5", "62,555"]) {
    assert.equal(readPercent(text).kind, "bad", text);
  }
  assert.equal(readPercent("").kind, "empty");
});

test("gravar e reabrir dá o mesmo texto e o mesmo valor", () => {
  for (const value of [60, 62.5, 7.25, 100]) {
    assert.deepEqual(readPercent(percentText(value)), { kind: "ok", value });
  }
  assert.equal(percentText(62.5), "62,5");
});

test("total da oferta: porcentagem igual em tudo sai como foi digitada", () => {
  const parts = (...list) => list.map(([value, pct]) => ({ value, pct }));
  assert.equal(percentText(blendedPercent(parts([100, 62.5], [33.33, 62.5]), 62.5)), "62,5");
  assert.equal(percentText(blendedPercent(parts([7, 33.33], [13, 33.33]), 60)), "33,33");
  assert.equal(percentText(blendedPercent(parts([10, 60], [90, 60]), 60)), "60");
  assert.equal(percentText(blendedPercent([], 62.5)), "62,5");
});

test("total da oferta: porcentagens misturadas mostram 1 casa quando não é inteira", () => {
  const parts = (...list) => list.map(([value, pct]) => ({ value, pct }));
  assert.equal(percentText(blendedPercent(parts([100, 60], [50, 70]), 60)), "63,3");
  assert.equal(percentText(blendedPercent(parts([100, 50], [100, 70]), 60)), "60");
  assert.equal(percentText(blendedPercent(parts([0, 50], [0, 70]), 60)), "60");
});
