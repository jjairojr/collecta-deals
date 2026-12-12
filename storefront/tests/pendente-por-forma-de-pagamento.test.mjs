import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

// G410: o pedido no cartão, pendente, dizia "Se você pagou com Pix". Textos do Designer (lote 133, b e c).
const { pendingText } = await import("../lib/order-waiting.ts");
const VOLTAR = " Se ainda não pagou, toque em Voltar ao pagamento.";

const CASOS = [
  ["pix", false, "Ainda não recebemos o seu Pix. Depois de pagar, ele costuma cair em alguns segundos, e esta página atualiza sozinha."],
  ["pix", true, "Ainda não recebemos o seu Pix. Depois de pagar, ele costuma cair em alguns segundos."],
  ["card", false, "Ainda não recebemos a resposta do cartão. Se você já pagou, não pague de novo: esta página atualiza sozinha."],
  ["card", true, "Ainda não recebemos a resposta do cartão. Se você já pagou, não pague de novo."],
  [undefined, false, "Ainda não recebemos a confirmação do Mercado Pago. Esta página atualiza sozinha."],
  [undefined, true, "Ainda não recebemos a confirmação do Mercado Pago."],
];

for (const [method, late, texto] of CASOS) {
  test(`pendente ${method ?? "sem forma"}${late ? ", depois do limite" : ""}`, () => {
    assert.equal(pendingText(method, { late, canPay: true }), texto + VOLTAR);
    assert.equal(pendingText(method, { late, canPay: false }), texto);
  });
}

test("cartão não fala em Pix; depois do limite ninguém promete que atualiza sozinho; sem travessão", () => {
  for (const late of [false, true]) {
    assert.doesNotMatch(pendingText("card", { late, canPay: true }), /Pix/);
  }
  for (const m of ["pix", "card", undefined]) {
    assert.doesNotMatch(pendingText(m, { late: true, canPay: true }), /sozinha/);
    assert.doesNotMatch(pendingText(m, { late: false, canPay: true }), /[—–]/);
  }
});
