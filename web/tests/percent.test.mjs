import assert from "node:assert/strict";
import { test } from "node:test";
import { percentText, readPercent } from "../src/percent.ts";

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
