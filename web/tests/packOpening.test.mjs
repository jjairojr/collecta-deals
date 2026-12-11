import assert from "node:assert/strict";
import { test } from "node:test";
import { openedNote, openingText } from "../src/packOpening.ts";

const box = { box: "Booster Box Beta", lot: 28, qty: 1, content: "Booster Beta", units: 36, fresh: false };

test("antes de abrir: o que sai do lote e o que entra", () => {
  assert.equal(
    openingText(box),
    "Abrir 1 Booster Box Beta: ficam 27 fechadas neste lote, e entram 36 unidades soltas de Booster Beta.",
  );
  assert.equal(
    openingText({ ...box, qty: 27 }),
    "Abrir 27 Booster Box Beta: fica 1 fechada neste lote, e entram 972 unidades soltas de Booster Beta.",
  );
  assert.equal(
    openingText({ ...box, qty: 28, units: 100 }),
    "Abrir 28 Booster Box Beta: não sobra nenhuma fechada neste lote, e entram 2.800 unidades soltas de Booster Beta.",
  );
});

test("produto novo: avisa que nasce oculto e sem preço", () => {
  assert.match(openingText({ ...box, fresh: true }), /de Booster Beta, um produto novo, oculto na vitrine e sem preço\.$/);
});

test("depois de abrir: conta com o que o servidor devolveu", () => {
  const saved = (child, units = 36) => ({ child: { name: "Booster Beta (PT-BR)", ...child }, link: { units } });
  assert.deepEqual(openedNote(box, saved({})), {
    title: "Caixa aberta: +36 Booster Beta (PT-BR).",
    detail: "Ele está oculto na vitrine e sem preço.",
  });
  assert.equal(
    openedNote({ ...box, qty: 2 }, saved({ listed: true, askBRL: 20 }, 30)).title,
    "2 caixas abertas: +60 Booster Beta (PT-BR).",
  );
  assert.equal(openedNote(box, saved({ listed: true, askBRL: 20 })).detail, "");
  assert.equal(openedNote(box, saved({ askBRL: 20 })).detail, "Ele está oculto na vitrine.");
  assert.equal(openedNote(box, saved({ listed: true })).detail, "Ele está sem preço.");
});

test("a abertura já tinha entrado: diz isso, sem inventar a situação do produto", () => {
  assert.deepEqual(openedNote(box, null), {
    title: "Caixa aberta: +36 Booster Beta.",
    detail: "Já tinha entrado na tentativa anterior.",
  });
});
