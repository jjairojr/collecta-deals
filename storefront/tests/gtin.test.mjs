import assert from "node:assert/strict";
import { test } from "node:test";
import { gtinCheckDigit, gtinLine, gtinToSend, hasGtin, readGtin } from "../lib/gtin.ts";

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
    assert.deepEqual(readGtin(code), { kind: "ok", value: code, format, internal: false }, code);
  }
});

test("EAN-8 confere pela mesma conta", () => {
  // 9638507 → 9×3+6+3×3+8+5×3+0+7×3 = 86, falta 4 para 90.
  assert.equal(gtinCheckDigit("9638507"), 4);
  assert.deepEqual(readGtin("96385074"), { kind: "ok", value: "96385074", format: "EAN-8", internal: false });
});

test("o dígito vem da dezena seguinte, e soma redonda dá zero", () => {
  assert.equal(gtinCheckDigit("789619238034"), 0);
  assert.equal(gtinCheckDigit("81019950201"), 4);
  assert.equal(gtinCheckDigit("000000000001"), 7);
  assert.equal(gtinCheckDigit("000000000000"), 0);
});

test("último número errado não confere, e a leitura não diz qual seria o certo", () => {
  assert.deepEqual(readGtin("7896192380341"), { kind: "wrong", value: "7896192380341", format: "EAN-13" });
  assert.deepEqual(readGtin("810199502015"), { kind: "wrong", value: "810199502015", format: "UPC-12" });
  assert.deepEqual(readGtin("96385070"), { kind: "wrong", value: "96385070", format: "EAN-8" });
});

test("dois números trocados de lugar também são pegos", () => {
  // 78 → 87 no começo muda a soma em 2 (pesos 1 e 3).
  assert.equal(readGtin("8796192380340").kind, "wrong");
});

test("espaço, hífen e ponto entre os números não atrapalham", () => {
  for (const typed of ["7 896192 38034 0", "789-6192-38034-0", "7.896192.38034.0", " 7896192380340 "]) {
    assert.deepEqual(readGtin(typed), { kind: "ok", value: "7896192380340", format: "EAN-13", internal: false }, typed);
  }
});

test("vazio é vazio: nada obriga a preencher", () => {
  for (const typed of ["", "   ", undefined, " - "]) {
    assert.deepEqual(readGtin(typed), { kind: "empty" });
  }
});

test("1 a 7 e 9 a 11 números é curto; 14 ou mais é longo", () => {
  for (const code of ["1", "1234567", "123456789", "12345678901"]) {
    assert.deepEqual(readGtin(code), { kind: "short", digits: code.length }, code);
  }
  for (const code of ["12345678901231", "123456789012345"]) {
    assert.deepEqual(readGtin(code), { kind: "long", digits: code.length }, code);
  }
});

test("letra no meio não vira número escondido, e a leitura diz a primeira", () => {
  for (const [typed, letter] of [["78961923803A0", "A"], ["ABC", "A"], ["7896192380340x", "x"], ["O896192380340", "O"], ["789/619", "/"]]) {
    assert.deepEqual(readGtin(typed), { kind: "letter", letter }, typed);
  }
});

// Os 13 casos da tabela do Designer e os 3 do adendo, com o texto exato da linha.
// Os mesmos de internal/trades/gtin_test.go: painel e servidor leem igual.
const VAZIO = "Sem código de barras: o Google não compara o preço. Os números ficam embaixo das barras, na caixa.";
const ERRADO = "Este código não confere. Algum número foi trocado: confira na caixa.";
const TABELA = [
  ["", "empty", VAZIO, "amber"],
  ["7896192380340", "ok", "✓ EAN-13 conferido", "emerald"],
  ["789 6192 38034 0", "ok", "✓ EAN-13 conferido", "emerald"],
  ["7896192380341", "wrong", ERRADO, "rose"],
  ["810199502014", "ok", "✓ UPC-12 conferido", "emerald"],
  ["810199502015", "wrong", ERRADO, "rose"],
  ["0810199502014", "ok", "✓ EAN-13 conferido", "emerald"],
  ["96385074", "ok", "✓ EAN-8 conferido", "emerald"],
  ["96385075", "wrong", ERRADO, "rose"],
  ["81019950", "wrong", ERRADO, "rose"],
  ["7896192", "short", "7 números. O código tem 8, 12 ou 13.", "slate"],
  ["78961923803", "short", "11 números. O código tem 8, 12 ou 13.", "slate"],
  ["78961923803401", "long", "14 números. O código tem 8, 12 ou 13: confira na caixa.", "rose"],
  ["78961923803A0", "letter", "Só números. Tire a letra “A”.", "rose"],
  ["2000000000008", "ok", "✓ EAN-13 conferido. Começa com 2: é código interno de loja, não vai para o Google.", "amber"],
];

test("a tabela do Designer: estado, texto e cor de cada linha", () => {
  for (const [typed, kind, text, tone] of TABELA) {
    const r = readGtin(typed);
    assert.equal(r.kind, kind, typed);
    const line = gtinLine(r);
    assert.equal(line.text, text, typed);
    assert.equal(line.tone, tone, typed);
    assert.equal(line.alert, tone === "rose", typed);
    assert.equal(line.invalid, kind === "wrong", typed);
  }
});

test("nunca mostra o dígito certo", () => {
  for (const typed of ["7896192380341", "810199502015", "96385075"]) {
    assert.doesNotMatch(gtinLine(readGtin(typed)).text, /\d/, typed);
  }
});

test("acessório vazio fica cinza, com o mesmo texto", () => {
  assert.deepEqual(gtinLine(readGtin(""), { accessory: true }), { text: VAZIO, tone: "slate", alert: false, invalid: false });
});

test("depois de salvar um código recusado, a linha de erro diz que não foi gravado", () => {
  assert.equal(gtinLine(readGtin("7896192380341"), { notSaved: true }).text, ERRADO + " Não foi gravado.");
  assert.equal(gtinLine(readGtin("78961923803A0"), { notSaved: true }).text, "Só números. Tire a letra “A”. Não foi gravado.");
  assert.equal(
    gtinLine(readGtin("78961923803401"), { notSaved: true }).text,
    "14 números. O código tem 8, 12 ou 13: confira na caixa. Não foi gravado.",
  );
  // O que grava não ganha o aviso.
  assert.equal(gtinLine(readGtin("7896192380340"), { notSaved: true }).text, "✓ EAN-13 conferido");
});

test("o que vai ao servidor: só números quando confere, vazio apaga, o resto vai como veio para ser recusado", () => {
  assert.equal(gtinToSend("789 6192-38034.0"), "7896192380340");
  assert.equal(gtinToSend("  "), "");
  assert.equal(gtinToSend(undefined), "");
  // Não some letra calado (G1013, 14792): vai inteiro e o servidor recusa.
  assert.equal(gtinToSend(" 78961923803A0 "), "78961923803A0");
  assert.equal(gtinToSend("7896192380341"), "7896192380341");
});

test("só o código que confere conta como tendo código", () => {
  assert.equal(hasGtin("7896192380340"), true);
  assert.equal(hasGtin("2000000000008"), true);
  for (const typed of ["", undefined, "7896192380341", "7896192", "78961923803A0"]) {
    assert.equal(hasGtin(typed), false, String(typed));
  }
});
