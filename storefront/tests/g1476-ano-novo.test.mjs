import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1476 (design.md, "G1476 · Ano-Novo"; Lead 26892): nenhuma entrega chega antes do Ano-Novo.
// - Variante (b), padrão: sem data de retirada. Variante (a): prazo da retirada numa constante.
// - "Antes do Ano-Novo" vale até 31/12 às 23h59 (Brasília). Em 01/01, só a nota que já existe.
//   Em 02/01, nada.
// - A linha da entrega só com TODAS as transportadoras com previsão depois de 31/12.
// - Só na (a): com CEP 74, a Retirada sobe para o 1º lugar, sem vir marcada.
// - Guia de presente: link no alto e pergunta no FAQ. O title não muda.
const ny = await import("../lib/new-year.ts");
const { NEW_YEAR_CLOSED_NOTE, NEW_YEAR_CLOSED_NOTE_LAST, deliveryBy } = await import("../lib/christmas.ts");
const { GUIDES, guideBySlug, guideFaq, guideMeta, guideNow } = await import("../lib/guides.ts");
const { GIFT_GUIDE_SLUG } = await import("../lib/gift-pickup.ts");

const le = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const view = le("components/checkout/CheckoutView.tsx");

// O exemplo do Explorer (E487) para a variante (a). Só o Jairo confirma o prazo de verdade.
const PRAZO = "2026-12-30T20:00";
const DEPOIS_DE_31 = ["2027-01-04", "2027-01-05", "2027-01-08"];
const NBSP = "\u00a0";
// A variante (b), dita sem a constante: quando o Jairo responder, só o G1476.1 muda.
const B = null;

test("G1476.1 o padrão é a variante (a): retirada até 30/12 às 20h (Jairo, pelo CEO)", () => {
  assert.equal(ny.NEW_YEAR_PICKUP_UNTIL, PRAZO);
  assert.match(le("lib/new-year.ts"), /export const NEW_YEAR_PICKUP_UNTIL: string \| null = "2026-12-30T20:00";/);
  assert.deepEqual(ny.pickupDeadline(PRAZO), { day: "30/12", hour: "20h" });
  assert.deepEqual(ny.pickupDeadline("2026-12-30T19:30"), { day: "30/12", hour: "19h30" });
});

test("G1476.2 as datas: 30/12, 31/12 às 23h59, 01/01 e 02/01 (hora de Brasília)", () => {
  for (const d of ["2026-12-26", "2026-12-30", "2026-12-30T10:00", "2026-12-31", "2026-12-31T23:59"]) {
    assert.equal(ny.beforeNewYear(d), true, d);
  }
  for (const d of ["2026-12-25T23:59", "2027-01-01", "2027-01-01T00:00", "2027-01-02", "2027-01-02T13:00", "2027-06-15"]) {
    assert.equal(ny.beforeNewYear(d), false, d);
  }
});

test("G1476.3 linha da entrega (b): texto da Designer, de 26/12 até 31/12 às 23h59", () => {
  assert.equal(ny.NEW_YEAR_SHIPPING_LINE_B, "Nenhuma entrega chega antes do Ano-Novo. Pela entrega, a previsão é a partir de 04/01.");
  for (const d of ["2026-12-29", "2026-12-30T10:00", "2026-12-31T23:59"]) {
    assert.equal(ny.newYearShippingLine(DEPOIS_DE_31, d, B), ny.NEW_YEAR_SHIPPING_LINE_B, d);
  }
  for (const d of ["2027-01-01T00:00", "2027-01-01T15:00", "2027-01-02", "2027-01-02T13:00"]) {
    assert.equal(ny.newYearShippingLine(DEPOIS_DE_31, d, B), null, d);
  }
});

test("G1476.4 a linha só aparece com TODAS as transportadoras depois de 31/12", () => {
  const d = "2026-12-30T10:00";
  assert.equal(ny.newYearShippingLine([], d, B), null, "sem cotação ainda");
  assert.equal(ny.newYearShippingLine(["2027-01-04", "2026-12-31"], d, B), null, "uma chega em 31/12");
  assert.equal(ny.newYearShippingLine(["2026-12-30"], d, B), null);
  assert.equal(ny.newYearShippingLine(["2027-01-04", undefined], d, B), null, "uma sem previsão");
  assert.equal(ny.newYearShippingLine(["2027-01-04"], d, B), ny.NEW_YEAR_SHIPPING_LINE_B);
  assert.equal(ny.allAfterNewYear([]), false);
  assert.equal(ny.allAfterNewYear(["2027-01-01"]), true);
});

test("G1476.5 a previsão das transportadoras bate com o texto: de 29/12, sempre a partir de 04/01", () => {
  for (const hoje of ["2026-12-29", "2026-12-30", "2026-12-31"]) {
    for (let dias = 1; dias <= 15; dias++) {
      const by = deliveryBy(dias, [], hoje);
      assert.ok(by >= "2027-01-04", `${hoje} ${dias} dias: ${by}`);
    }
  }
  // Em 28/12 o SEDEX de 1 dia útil ainda chega em 31/12: nenhuma linha (e nenhuma pergunta no guia).
  assert.equal(deliveryBy(1, [], "2026-12-28"), "2026-12-31");
  assert.equal(ny.newYearShippingLine([deliveryBy(1, [], "2026-12-28"), deliveryBy(5, [], "2026-12-28")], "2026-12-28T15:00", B), null);
});

test("G1476.6 linha da entrega (a): até {DIA} às {HORA}; depois do prazo, a partir de 02/01", () => {
  assert.equal(
    ny.newYearShippingLine(DEPOIS_DE_31, "2026-12-30T19:59", PRAZO),
    `Nenhuma entrega chega antes do Ano-Novo. Retirada na loja em Goiânia até 30/12 às${NBSP}20h ou a partir de 02/01.`,
  );
  for (const d of ["2026-12-30T20:00", "2026-12-31T23:59"]) {
    assert.equal(ny.newYearShippingLine(DEPOIS_DE_31, d, PRAZO), ny.NEW_YEAR_SHIPPING_LINE_LATE, d);
  }
  assert.equal(ny.NEW_YEAR_SHIPPING_LINE_LATE, "Nenhuma entrega chega antes do Ano-Novo. Retirada na loja em Goiânia a partir de 02/01.");
  assert.equal(ny.newYearShippingLine(DEPOIS_DE_31, "2027-01-01T00:00", PRAZO), null);
  assert.equal(ny.newYearShippingLine(DEPOIS_DE_31, "2027-01-02", PRAZO), null);
});

test("G1476.7 nota da Retirada: (b) igual à de hoje; (a) com o prazo; 01/01 a de hoje; 02/01 nada", () => {
  // (b)
  for (const d of ["2026-12-30T10:00", "2026-12-31T23:59"]) {
    assert.equal(ny.newYearPickupNote(d, B), NEW_YEAR_CLOSED_NOTE, d);
  }
  assert.equal(ny.newYearPickupNote("2027-01-01T10:00", B), NEW_YEAR_CLOSED_NOTE_LAST);
  assert.equal(ny.newYearPickupNote("2027-01-02T10:00", B), null);
  // (a)
  assert.equal(
    ny.newYearPickupNote("2026-12-30T19:59", PRAZO),
    `Ano-Novo: loja fechada em 31/12 e 01/01. Retirada até 30/12 às${NBSP}20h ou a partir de 02/01.`,
  );
  for (const d of ["2026-12-30T20:00", "2026-12-31T23:59"]) {
    assert.equal(ny.newYearPickupNote(d, PRAZO), "Ano-Novo: loja fechada em 31/12 e 01/01. Retirada a partir de 02/01.", d);
  }
  assert.equal(ny.newYearPickupNote("2027-01-01T00:00", PRAZO), "Ano-Novo: loja fechada em 01/01.");
  assert.equal(ny.newYearPickupNote("2027-01-02T00:00", PRAZO), null);
});

test("G1476.8 Retirada em 1º só na (a), com CEP 74, com a linha e antes do prazo", () => {
  const d = "2026-12-30T10:00";
  assert.equal(ny.pickupFirstForNewYear("74120020", true, d, PRAZO), true);
  assert.equal(ny.pickupFirstForNewYear("74993501", true, d, PRAZO), true);
  assert.equal(ny.pickupFirstForNewYear("01310100", true, d, PRAZO), false, "CEP de SP: ordem de sempre");
  assert.equal(ny.pickupFirstForNewYear("74120020", false, d, PRAZO), false, "sem a linha da entrega");
  assert.equal(ny.pickupFirstForNewYear("74120020", true, "2026-12-30T20:00", PRAZO), false, "depois do prazo");
  assert.equal(ny.pickupFirstForNewYear("74120020", true, "2027-01-01T10:00", PRAZO), false);
  // (b): nunca muda a ordem.
  for (const t of ["2026-12-29", d, "2026-12-31T23:59"]) {
    assert.equal(ny.pickupFirstForNewYear("74120020", true, t, B), false, t);
  }
  assert.equal(ny.NEW_YEAR_PICKUP_FIRST_LINE, "A única opção antes do Ano-Novo.");
});

const guia = guideBySlug(GIFT_GUIDE_SLUG);
const PRAZO_Q = "Quanto tempo o presente leva para chegar?";

test("G1476.9 guia: link no alto e pergunta antes da do prazo, de 29/12 até 31/12 às 23h59", () => {
  for (const d of ["2026-12-29", "2026-12-30T10:00", "2026-12-31T23:59"]) {
    const g = guideNow(guia, d);
    assert.deepEqual(g.question, { label: "Chega antes do Ano-Novo?", href: "#chega-antes-do-ano-novo" }, d);
    const faq = guideFaq(guia, d);
    const i = faq.findIndex((f) => f.id === "chega-antes-do-ano-novo");
    assert.ok(i >= 0, d);
    assert.equal(faq[i].q, "O presente chega antes do Ano-Novo?");
    // A resposta segue a variante da constante; na (b), a da Designer.
    assert.equal(faq[i].a, ny.newYearAnswer(d));
    assert.equal(ny.newYearAnswer(d, B), ny.NEW_YEAR_ANSWER_B, d);
    assert.equal(faq[i + 1].q, PRAZO_Q, "logo antes da pergunta do prazo");
    assert.equal(faq.length, guia.faq.length + 1, "uma pergunta a mais, sem repetir");
    // A página chama guideNow e depois guideFaq no resultado: a pergunta entra 1 vez.
    assert.equal(guideFaq(g, d).filter((f) => f.id === "chega-antes-do-ano-novo").length, 1, d);
    // O title e a description não mudam.
    assert.deepEqual(guideMeta(guia, d), { metaTitle: guia.metaTitle, description: guia.description }, d);
    assert.equal(g.title, guia.title, d);
  }
  assert.equal(
    ny.NEW_YEAR_ANSWER_B,
    "Pela entrega, a previsão é a partir de 04/01, também em Goiânia. Em Goiânia, você pode escolher a retirada na loja e combinar o dia pelo WhatsApp. A loja fecha em 31/12 e 01/01.",
  );
});

test("G1476.10 guia: em 28/12 (SEDEX ainda chega em 31/12), 01/01 e 02/01, nada", () => {
  for (const d of ["2026-12-28T15:00", "2027-01-01T00:00", "2027-01-02"]) {
    assert.equal(ny.newYearGuideAsk(d), false, d);
    assert.deepEqual(guideNow(guia, d), guia, d);
    assert.deepEqual(guideFaq(guia, d), guia.faq, d);
  }
});

test("G1476.11 guia (a): respostas com o prazo e depois dele", () => {
  assert.equal(
    ny.newYearAnswer("2026-12-30T19:59", PRAZO),
    `Pela entrega, não: a previsão é a partir de 04/01, também em Goiânia. Para ter antes do Ano-Novo, retire na loja em Goiânia até 30/12 às${NBSP}20h, de graça: escolha a retirada no checkout. A loja fecha em 31/12 e 01/01.`,
  );
  for (const d of ["2026-12-30T20:00", "2026-12-31T23:59"]) {
    assert.equal(
      ny.newYearAnswer(d, PRAZO),
      "Pela entrega, não: a previsão é a partir de 04/01. A loja fecha em 31/12 e 01/01, e a retirada volta em 02/01.",
      d,
    );
  }
  assert.equal(ny.newYearAnswer("2027-01-01T00:00", PRAZO), null);
});

test("G1476.12 só o guia de presente muda", () => {
  for (const g of GUIDES.filter((x) => x.slug !== GIFT_GUIDE_SLUG)) {
    assert.deepEqual(guideNow(g, "2026-12-30T10:00"), g, g.slug);
    assert.deepEqual(guideFaq(g, "2026-12-30T10:00"), g.faq, g.slug);
  }
});

test("G1476.13 checkout: a linha acima das opções, pela previsão de cada transportadora", () => {
  assert.match(
    view,
    /const newYearLine =\s*hasCEP && !localScreen && !christmasLine\s*\? newYearShippingLine\(\(carriers \?\? \[\]\)\.map\(\(s\) => deliveryBy\(s\.deliveryDays, lines\)\)\)\s*: null;/,
  );
  const line = view.indexOf("{newYearLine && <p");
  assert.ok(line > view.indexOf("{christmasLine && <p") && line < view.indexOf('role="radiogroup" aria-label="Como receber"'));
  assert.match(view, /\{newYearLine && <p className="mb-3 text-sm font-bold text-white">\{newYearLine\}<\/p>\}/);
  assert.equal(view.split("{newYearLine}").length - 1, 1, "uma linha só, nada em cada transportadora");
});

test("G1476.14 checkout: a Retirada sobe sem vir marcada; preço e frete iguais", () => {
  assert.match(view, /const newYearFirst = pickupFirstForNewYear\(cepDigits, !!newYearLine\);/);
  assert.match(view, /const pickupFirst = pickupFirstForChristmas\(cepDigits\) \|\| newYearFirst;/);
  assert.ok(view.indexOf("const newYearLine =") < view.indexOf("const newYearFirst ="));
  assert.ok(view.indexOf("const newYearFirst =") < view.indexOf("const pickupFirst ="));
  assert.match(view, /\.\.\.\(newYearFirst \? \[NEW_YEAR_PICKUP_FIRST_LINE\] : \[\]\)/);
  for (const u of view.match(/[^\n]*(?:newYearLine|newYearFirst)\b[^\n]*/g)) {
    assert.doesNotMatch(u, /setMode|pickMode|setCarrierID|showLocal|setPayment|price|Cents|BRL/, u);
  }
  // A nota da Retirada e do PickupPlace vêm da conta da retirada (na b, o mesmo texto de hoje).
  assert.match(view, /const newYearClosed = useNewYearClosed\(null, true\);/);
  assert.match(view, /<ChristmasClosedNote retirada className="font-bold text-white" \/>/);
  const note = le("components/chrome/ChristmasClosedNote.tsx");
  assert.match(note, /setNote\(pickup \? newYearPickupNote\(\) : newYearClosedNote\(\)\);/);
  assert.match(note, /const newYearNote = useNewYearClosed\(newYear, retirada\);/);
});
