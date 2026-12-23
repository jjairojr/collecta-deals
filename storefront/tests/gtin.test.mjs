import assert from "node:assert/strict";
import { test } from "node:test";
import { gtinCheckDigit, readGtin } from "../lib/gtin.ts";

// Códigos que já estão no catálogo de teste (storefront/tests/catalogo-168a.json)
// e nos testes do painel. Nenhum foi buscado na internet.
const VALIDOS = [
  ["7896192380340", "EAN-13"],
  ["7896192369703", "EAN-13"],
  ["4521329427669", "EAN-13"],
  ["0000000000017", "EAN-13"],
  ["810199502014", "UPC-12"],
  ["196214156234", "UPC-12"],
  ["810155276201", "UPC-12"],
];

test("os códigos de verdade do catálogo de teste passam, cada um no seu formato", () => {
  for (const [code, format] of VALIDOS) {
    assert.deepEqual(readGtin(code), { kind: "ok", value: code, format }, code);
  }
});

test("EAN-8 confere pela mesma conta", () => {
  // 9638507 → 9×3+6+3×3+8+5×3+0+7×3 = 86, falta 4 para 90.
  assert.equal(gtinCheckDigit("9638507"), 4);
  assert.deepEqual(readGtin("96385074"), { kind: "ok", value: "96385074", format: "EAN-8" });
});

test("o dígito vem da dezena seguinte, e soma redonda dá zero", () => {
  assert.equal(gtinCheckDigit("789619238034"), 0);
  assert.equal(gtinCheckDigit("81019950201"), 4);
  assert.equal(gtinCheckDigit("000000000001"), 7);
  assert.equal(gtinCheckDigit("000000000000"), 0);
});

test("último número errado diz qual seria o certo", () => {
  assert.deepEqual(readGtin("7896192380341"), {
    kind: "bad", reason: "digito", value: "7896192380341", format: "EAN-13", expected: 0,
  });
  assert.deepEqual(readGtin("810199502015"), {
    kind: "bad", reason: "digito", value: "810199502015", format: "UPC-12", expected: 4,
  });
  assert.deepEqual(readGtin("96385070"), {
    kind: "bad", reason: "digito", value: "96385070", format: "EAN-8", expected: 4,
  });
});

test("dois números trocados de lugar também são pegos", () => {
  // 78 → 87 no começo muda a soma em 2 (pesos 1 e 3).
  assert.equal(readGtin("8796192380340").kind, "bad");
});

test("espaço, hífen e ponto entre os números não atrapalham", () => {
  for (const typed of ["7 896192 38034 0", "789-6192-38034-0", "7.896192.38034.0", " 7896192380340 "]) {
    assert.deepEqual(readGtin(typed), { kind: "ok", value: "7896192380340", format: "EAN-13" }, typed);
  }
});

test("vazio é vazio: nada obriga a preencher", () => {
  for (const typed of ["", "   ", undefined, " - "]) {
    assert.deepEqual(readGtin(typed), { kind: "empty" });
  }
});

test("tamanho fora de 8, 12 e 13 diz quantos números vieram", () => {
  for (const code of ["1234567", "123456789", "12345678901", "12345678901231", "1"]) {
    assert.deepEqual(readGtin(code), { kind: "bad", reason: "tamanho", digits: code.length }, code);
  }
});

test("letra no meio não vira número escondido", () => {
  for (const typed of ["78961923803A0", "ABC", "7896192380340x", "O896192380340"]) {
    assert.deepEqual(readGtin(typed), { kind: "bad", reason: "letras" }, typed);
  }
});
