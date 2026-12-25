import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1098: o botão final do checkout diz GERAR PIX no celular e no computador (G433).
const checkout = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8")
  .replace(/\/\/[^\n]*/g, "")
  .replace(/\s+/g, " ");

// Os rótulos de um ternário "pixHere ? A : B", na ordem em que aparecem.
const pixLabels = (code) => [...code.matchAll(/pixHere \? "([^"]+)" : "([^"]+)"/g)].map((m) => [m[1], m[2]]);
// Só o rótulo do Pix: no computador, o "senão" agora é outro ternário (G1099).
const pixFirst = (code) => [...code.matchAll(/pixHere \? "([^"]+)" :/g)].map((m) => m[1]);

const desktop = checkout.slice(checkout.indexOf("const actionLabel ="), checkout.indexOf('"CONTINUAR"', checkout.indexOf("const actionLabel =")));
const barStart = checkout.indexOf('"ABRIR NAVEGADOR"');
const bar = checkout.slice(barStart, checkout.indexOf('"CONTINUAR"', barStart));

test("G1098.1: a partir de lg, a Revisão com o Pix no site diz GERAR PIX", () => {
  assert.equal(pixFirst(desktop).at(-1), "GERAR PIX");
  // O "senão" (cartão no site e Pix ou cartão de fora) está no g1099-pagar-com-cartao.
});

test("G1098.2: o computador e a barra do celular dizem o mesmo com o Pix no site", () => {
  assert.equal(pixFirst(desktop).at(-1), pixFirst(bar).at(-1));
  assert.equal(pixLabels(bar).at(-1)[0], "GERAR PIX");
});

test("G1098.3: nenhum botão do checkout diz PAGAR COM PIX", () => {
  assert.doesNotMatch(checkout, /PAGAR COM PIX/);
});

test("G1098.4: o resto do botão não muda (cartão, Pix de fora, enviando e app)", () => {
  assert.deepEqual(pixLabels(desktop)[0], ["GERANDO O PIX...", "ABRINDO PAGAMENTO..."]);
  assert.deepEqual(pixLabels(bar), [
    ["GERANDO...", "ABRINDO..."],
    ["GERAR PIX", "PAGAR"],
  ]);
  assert.ok(desktop.includes('cardOutside && step >= STEP_PAYMENT ? "CARTÃO: ABRIR NO NAVEGADOR"'));
});

test("G1098.5: o botão de lg mostra o actionLabel e a barra some a partir de lg", () => {
  assert.match(checkout, /className="mt-5 hidden w-full [^"]* lg:block"[^>]*> \{actionLabel\} <\/button>/);
  assert.match(checkout, /barra-fixa barra-checkout [^`]* lg:hidden`/);
});
