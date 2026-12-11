import assert from "node:assert/strict";
import { test } from "node:test";
import { moneyOf, moneyText, optionalMoneyOf, readMoney } from "../src/money.ts";

const ok = (text, value, guessed = false) =>
  assert.deepEqual(readMoney(text), { kind: "ok", value, guessed }, JSON.stringify(text));

test("valor em português é lido inteiro, com milhar e centavos", () => {
  ok("1.250,00", 1250);
  ok("1250,5", 1250.5);
  ok("R$ 1.234,56", 1234.56);
  ok("R$ 1.234,56", 1234.56);
  ok("1.000.000,00", 1000000);
  ok("1250", 1250);
  ok("34,05", 34.05);
  ok("27,07", 27.07);
  ok("187,04", 187.04);
  ok(",50", 0.5);
  ok("0", 0);
  ok("US$ 12,50", 12.5);
});

test("só com ponto o valor entendido é mostrado antes de gravar", () => {
  ok("1.250", 1250, true);
  ok("1.25", 1.25, true);
  ok("34.05", 34.05, true);
  ok("0.50", 0.5, true);
  ok("1.234.567", 1234567, true);
});

test("cada tecla de 1.250,00 e de 34,05 continua legível", () => {
  for (const full of ["1.250,00", "34,05", "134.05", "R$ 1.234,56"]) {
    const start = full.startsWith("R$") ? 4 : 1;
    for (let i = start; i <= full.length; i++) {
      assert.equal(readMoney(full.slice(0, i)).kind, "ok", full.slice(0, i));
    }
  }
});

test("o que não dá para entender é erro, nunca zero", () => {
  const bad = ["abc", "12x", "1,234.56", "1.2345", "1,250", "0.250", "12.50,00", "1 250", "10%", "R$", ",", ".", "--5", "1e3", "Infinity", "NaN"];
  for (const text of bad) {
    assert.equal(readMoney(text).kind, "bad", text);
    assert.throws(() => moneyOf("Preço", text), /^Error: Preço: /, text);
    assert.throws(() => optionalMoneyOf("Frete", text), /^Error: Frete: /, text);
  }
});

test("negativo é recusado com o motivo", () => {
  for (const text of ["-5", "−5,00", "R$ -10"]) {
    assert.deepEqual(readMoney(text), { kind: "bad", reason: "O valor não pode ser negativo." });
  }
});

test("vazio só vale zero nos campos opcionais", () => {
  assert.equal(readMoney("").kind, "empty");
  assert.equal(readMoney("  ").kind, "empty");
  assert.throws(() => moneyOf("Preço", ""), /escreva um valor/);
  assert.equal(optionalMoneyOf("Frete", " "), 0);
});

test("valor gravado volta igual se ninguém mexeu no campo", () => {
  for (const saved of [12.3456, 26.58, 593.4, 1250, 0, 34.05, 12.005]) {
    assert.equal(moneyOf("Custo", moneyText(saved), saved), saved);
  }
  assert.equal(moneyText(593.4), "593,40");
  assert.equal(moneyText(1250), "1250");
  assert.equal(moneyOf("Custo", "12,36", 12.3456), 12.36);
});
