import assert from "node:assert/strict";
import { test } from "node:test";
import { gtinCheckDigit, gtinLine, gtinLive, gtinSpeak, gtinToSend, gtinVerdict, gtinVoiceStart, hasGtin, readGtin } from "../src/gtin.ts";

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
    // G1039: todo erro certo ganha aria-invalid, não só o "não confere".
    assert.equal(line.invalid, tone === "rose", typed);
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

// G1026 (design.md, seção G1026): com o campo em foco, o 8º e o 12º número ficam
// neutros; o 13º número e a saída do campo decidem.
const NEUTRO = (n) => ({ text: `${n} ${n === 1 ? "número" : "números"}. O código tem 8, 12 ou 13.`, tone: "slate", alert: false, invalid: false });

test("G1026: EAN-13 digitado um número por vez não acusa nada antes do 13º", () => {
  // 7896192380340: o 8º não confere e o 12º confere como UPC-12 por acaso.
  // 0000000000017: o 8º confere como EAN-8 por acaso.
  for (const code of ["7896192380340", "0000000000017", "7896192369703"]) {
    for (let n = 1; n <= 12; n++) {
      const r = readGtin(code.slice(0, n));
      const line = gtinLine(r, { typing: true });
      assert.equal(line.alert, false, `${code} ${n}`);
      assert.equal(line.invalid, false, `${code} ${n}`);
      assert.equal(gtinLive(r, true), undefined, `${code} ${n}`);
    }
    const r = readGtin(code);
    assert.deepEqual(gtinLine(r, { typing: true }), { text: "✓ EAN-13 conferido", tone: "emerald", alert: false, invalid: false }, code);
    assert.equal(gtinLive(r, true), "polite", code);
  }
  // Sem o foco, as mesmas paradas acusam: o teste acima prova algo.
  assert.equal(gtinLine(readGtin("78961923")).alert, true);
  assert.equal(gtinLive(readGtin("789619238034")), "polite");
  assert.equal(gtinLive(readGtin("00000000")), "polite");
});

test("G1026: 8 ou 12 que não conferem, em foco, mostram a linha neutra com a conta", () => {
  assert.deepEqual(gtinLine(readGtin("78961923"), { typing: true }), NEUTRO(8));
  assert.deepEqual(gtinLine(readGtin("810199502015"), { typing: true }), NEUTRO(12));
  assert.deepEqual(gtinLine(readGtin("8101-9950 2015"), { typing: true }), NEUTRO(12));
});

test("G1026: depois de salvar recusado, 8 e 12 que não conferem acusam mesmo em foco", () => {
  for (const typed of ["78961923", "810199502015"]) {
    const r = readGtin(typed);
    const line = gtinLine(r, { typing: true, notSaved: true });
    assert.deepEqual(line, gtinLine(r, { notSaved: true }), typed);
    assert.equal(line.text, `${ERRADO} Não foi gravado.`, typed);
    assert.equal(line.tone, "rose", typed);
    assert.equal(line.alert, true, typed);
    assert.equal(line.invalid, true, typed);
  }
});

test("G1026: 13 números errados acusam na hora, mesmo em foco", () => {
  const line = gtinLine(readGtin("7896192380341"), { typing: true });
  assert.equal(line.text, ERRADO);
  assert.equal(line.alert, true);
  assert.equal(line.invalid, true);
});

test("G1026: ao sair do campo, 8 e 12 que não conferem voltam a acusar", () => {
  for (const typed of ["78961923", "96385075", "810199502015"]) {
    for (const opts of [{}, { typing: false }]) {
      const line = gtinLine(readGtin(typed), opts);
      assert.equal(line.text, ERRADO, typed);
      assert.equal(line.alert, true, typed);
      assert.equal(line.invalid, true, typed);
    }
  }
});

test("G1026: EAN-8 e UPC-12 seguem aceitos; em foco ficam verdes, mas calados", () => {
  for (const [typed, format] of [["96385074", "EAN-8"], ["810199502014", "UPC-12"]]) {
    const r = readGtin(typed);
    const line = { text: `✓ ${format} conferido`, tone: "emerald", alert: false, invalid: false };
    assert.deepEqual(gtinLine(r, { typing: true }), line, typed);
    assert.deepEqual(gtinLine(r, { typing: false }), line, typed);
    assert.equal(gtinLive(r, true), undefined, typed);
    assert.equal(gtinLive(r, false), "polite", typed);
    assert.equal(hasGtin(typed), true, typed);
  }
  for (const typed of ["", "7896192", "78961923", "7896192380341"]) {
    assert.equal(gtinLive(readGtin(typed), false), undefined, typed);
  }
});

test("G1026: letra e 14 números são erro certo e acusam mesmo em foco", () => {
  for (const typed of ["78961923803A0", "7896A", "78961923803401"]) {
    const line = gtinLine(readGtin(typed), { typing: true });
    assert.equal(line.alert, true, typed);
    assert.equal(line.tone, "rose", typed);
    assert.equal(line.invalid, true, typed);
  }
});

test("G1026: o singular do 1 número", () => {
  assert.equal(gtinLine(readGtin("7")).text, "1 número. O código tem 8, 12 ou 13.");
  assert.equal(gtinLine(readGtin("78")).text, "2 números. O código tem 8, 12 ou 13.");
  assert.equal(gtinLine(readGtin("7"), { notSaved: true }).text, "1 número. O código tem 8, 12 ou 13. Não foi gravado.");
  assert.equal(gtinLine(readGtin("78961923803401")).text, "14 números. O código tem 8, 12 ou 13: confira na caixa.");
});

test("G1026: o aviso de não gravado, sem o foco, segue igual", () => {
  assert.equal(gtinLine(readGtin("96385075"), { notSaved: true }).text, ERRADO + " Não foi gravado.");
});

// G1039: o leitor de tela. Simula o campo: abre com um valor, ganha foco, recebe
// os números um por um e perde o foco. Anúncio é uma região que muda para um texto
// não vazio. Só dado inventado.
const verdict = (value, typing, opts = {}) => {
  const r = readGtin(value);
  return gtinVerdict(r, gtinLine(r, { ...opts, typing }), typing);
};
function session(start, typed, { blur = true, opts = {} } = {}) {
  let v = gtinVoiceStart(verdict(start, false, opts));
  const said = [];
  const step = (value, typing) => {
    const next = gtinSpeak(v, verdict(value, typing, opts));
    for (const region of ["polite", "alert"]) {
      if (next.said[region] !== v.said[region] && next.said[region] !== "") {
        said.push([region, next.said[region]]);
      }
    }
    v = next;
  };
  step(start, true);
  for (const value of typed) {
    step(value, true);
  }
  if (blur) {
    step(typed.length ? typed[typed.length - 1] : start, false);
  }
  return { said, voice: v };
}
const byHand = (code) => [...code].map((_, i) => code.slice(0, i + 1));

test("G1039: as regiões começam vazias, também com um código que já veio", () => {
  for (const value of ["", "7896192380340", "96385074", "810199502014", "7896192380341", "78961923803A0", "78961923803401"]) {
    assert.deepEqual(gtinVoiceStart(verdict(value, false)).said, { polite: "", alert: "" }, value);
    // Abrir, entrar e sair do campo sem mudar nada não anuncia.
    const { said, voice } = session(value, []);
    assert.deepEqual(said, [], value);
    assert.equal(voice.said.polite, "", value);
  }
});

test("G1039: EAN-13 digitado anuncia uma vez só, no 13º, e a saída não repete", () => {
  for (const code of ["7896192380340", "0000000000017"]) {
    assert.deepEqual(session("", byHand(code)).said, [["polite", "✓ EAN-13 conferido"]], code);
    assert.deepEqual(session("", byHand(code), { blur: false }).said, [["polite", "✓ EAN-13 conferido"]], code);
  }
});

test("G1039: EAN-8 e UPC-12 digitados à mão são anunciados ao sair do campo", () => {
  for (const [code, format] of [["96385074", "EAN-8"], ["810199502014", "UPC-12"]]) {
    assert.deepEqual(session("", byHand(code), { blur: false }).said, [], code);
    assert.deepEqual(session("", byHand(code)).said, [["polite", `✓ ${format} conferido`]], code);
  }
});

test("G1039: voltar ao campo e sair de novo sem mudar o código não repete", () => {
  let { voice } = session("", byHand("96385074"));
  for (const typing of [true, false, true, false]) {
    const next = gtinSpeak(voice, verdict("96385074", typing));
    assert.equal(next.said.polite, "", String(typing));
    voice = next;
  }
});

test("G1039: o erro de letra e de 14 números vai à região de alerta, uma vez por texto", () => {
  assert.deepEqual(session("", ["7", "7A", "7AB"]).said, [["alert", "Só números. Tire a letra “A”."]]);
  const fourteen = byHand("78961923803401");
  assert.deepEqual(session("", fourteen).said, [
    ["polite", "✓ EAN-13 conferido"],
    ["alert", "14 números. O código tem 8, 12 ou 13: confira na caixa."],
  ]);
  // Tirar o erro limpa a região sem anunciar.
  const fixed = session("", ["7A", "7"]);
  assert.deepEqual(fixed.said, [["alert", "Só números. Tire a letra “A”."]]);
  assert.equal(fixed.voice.said.alert, "");
});

test("G1039: nada de veredito velho na região; o 8º e o 12º seguem calados no caminho", () => {
  // EAN-13 anunciado e depois o último número apagado: a região fica vazia.
  const back = session("", [...byHand("7896192380340"), "789619238034"], { blur: false });
  assert.equal(back.voice.said.polite, "");
  for (const code of ["7896192380340", "0000000000017"]) {
    const midway = session("", byHand(code).slice(0, 12), { blur: false });
    assert.deepEqual(midway.said, [], code);
  }
});

test("G1039: depois de salvar recusado, o erro é anunciado na hora", () => {
  const before = gtinVoiceStart(verdict("7896192380341", false));
  const after = gtinSpeak(before, verdict("7896192380341", false, { notSaved: true }));
  assert.equal(after.said.alert, "Este código não confere. Algum número foi trocado: confira na caixa. Não foi gravado.");
});

test("G1039: sem mudança, o passo devolve o mesmo objeto", () => {
  const v = gtinVoiceStart(verdict("7896192380340", false));
  assert.equal(gtinSpeak(v, verdict("7896192380340", false)), v);
  assert.equal(gtinSpeak(v, verdict("7896192380340", true)), v);
});
