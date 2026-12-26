import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1099: com o formulário do cartão aqui no site, o botão final de lg diz PAGAR COM CARTÃO.
// O celular segue PAGAR. Pix ou cartão de fora do site seguem PAGAR COM MERCADO PAGO.
const raw = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8");
const checkout = raw.replace(/\/\/[^\n]*/g, "").replace(/\s+/g, " ");

const between = (from, to) => {
  const start = checkout.indexOf(from);
  assert.ok(start >= 0, `achou ${from}`);
  const end = checkout.indexOf(to, start + from.length);
  assert.ok(end > start, `achou o fim de ${from}`);
  return checkout.slice(start + from.length, end);
};

// As expressões do jeito que estão no código, rodadas como JS.
const pixHereExpr = between("const pixHere =", ";");
const cardHereExpr = between("const cardHere =", ";");
const desktopExpr = between("const actionLabel =", ";");
const barExpr = between('disabled={actionDisabled} className={`min-h-[48px]', "</button>");
const barCode = barExpr.slice(barExpr.indexOf("> {") + 3, barExpr.lastIndexOf("}"));

const vars = ["cardOutside", "step", "STEP_PAYMENT", "submitting", "pixHere", "cardHere"];
const run = (expr, env) => new Function(...vars, `return (${expr});`)(...vars.map((v) => env[v]));
const here = (expr, payment, pixInSite, cardInSite) =>
  new Function("payment", "pixInSite", "cardInSite", `return (${expr});`)(payment, pixInSite, cardInSite);

const labels = ({ payment, pixInSite = true, cardInSite = true, inApp = false, step = 4, submitting = false }) => {
  const env = {
    // cardGoesOutside: no app, o cartão vai para o navegador.
    cardOutside: inApp && payment === "card",
    step,
    STEP_PAYMENT: 3,
    submitting,
    pixHere: here(pixHereExpr, payment, pixInSite, cardInSite),
    cardHere: here(cardHereExpr, payment, pixInSite, cardInSite),
  };
  return [run(desktopExpr, env), run(barCode, env)];
};

test("G1099.1: cartão no site, a partir de lg, diz PAGAR COM CARTÃO; o celular segue PAGAR", () => {
  assert.deepEqual(labels({ payment: "card" }), ["PAGAR COM CARTÃO", "PAGAR"]);
  assert.deepEqual(labels({ payment: "card", pixInSite: false }), ["PAGAR COM CARTÃO", "PAGAR"]);
});

test("G1099.2: cartão de fora do site segue PAGAR COM MERCADO PAGO", () => {
  assert.deepEqual(labels({ payment: "card", cardInSite: false }), ["PAGAR COM MERCADO PAGO", "PAGAR"]);
  assert.deepEqual(labels({ payment: "card", cardInSite: false, pixInSite: false }), ["PAGAR COM MERCADO PAGO", "PAGAR"]);
});

test("G1099.3: Pix de fora segue PAGAR COM MERCADO PAGO, mesmo com o cartão no site", () => {
  assert.deepEqual(labels({ payment: "pix", pixInSite: false }), ["PAGAR COM MERCADO PAGO", "PAGAR"]);
  assert.deepEqual(labels({ payment: "pix", pixInSite: false, cardInSite: false }), ["PAGAR COM MERCADO PAGO", "PAGAR"]);
});

test("G1099.4: o resto não muda (Pix no site, enviando, app e etapas 1 a 3)", () => {
  assert.deepEqual(labels({ payment: "pix" }), ["GERAR PIX", "GERAR PIX"]);
  assert.deepEqual(labels({ payment: "card", submitting: true }), ["ABRINDO PAGAMENTO...", "ABRINDO..."]);
  assert.deepEqual(labels({ payment: "pix", submitting: true }), ["GERANDO O PIX...", "GERANDO..."]);
  assert.deepEqual(labels({ payment: "card", inApp: true }), ["CARTÃO: ABRIR NO NAVEGADOR", "ABRIR NAVEGADOR"]);
  assert.deepEqual(labels({ payment: "card", inApp: true, step: 3 }), ["CARTÃO: ABRIR NO NAVEGADOR", "ABRIR NAVEGADOR"]);
  for (const step of [1, 2, 3]) {
    assert.deepEqual(labels({ payment: "card", step }), ["CONTINUAR", "CONTINUAR"]);
    assert.deepEqual(labels({ payment: "pix", step }), ["CONTINUAR", "CONTINUAR"]);
  }
});

test("G1099.5: PAGAR COM CARTÃO só no botão de lg; a barra do celular não tem", () => {
  assert.equal(checkout.split('"PAGAR COM CARTÃO"').length - 1, 1);
  assert.ok(!barCode.includes("PAGAR COM CARTÃO"));
  assert.match(checkout, /className="mt-5 hidden w-full [^"]* lg:block"[^>]*> \{actionLabel\} <\/button>/);
  // Cabe onde o texto de hoje já cabe: tem menos letras que PAGAR COM MERCADO PAGO.
  assert.ok("PAGAR COM CARTÃO".length < "PAGAR COM MERCADO PAGO".length);
});

test("G1099.6: o botão de lg tem px-4, como a barra do celular, e a letra segue 11px", () => {
  const lg = checkout.match(/className="(mt-5 hidden w-full [^"]* lg:block)"[^>]*> \{actionLabel\} <\/button>/);
  assert.ok(lg, "o botão de lg existe");
  const cls = lg[1].split(" ");
  assert.ok(cls.includes("px-4"));
  assert.ok(!cls.includes("px-6"));
  assert.ok(cls.includes("text-[11px]"));
  assert.ok(cls.includes("font-pixel"));
});
