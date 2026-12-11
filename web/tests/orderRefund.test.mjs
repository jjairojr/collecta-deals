import assert from "node:assert/strict";
import { test } from "node:test";
import { moneyStatus, moneyWarning, stockOnly } from "../src/orderRefund.ts";

const order = (status, mp = {}) => ({ status, mp: { paymentID: 77, status: "approved", ...mp } });
const warning = "Isto não devolve o dinheiro. Devolva no Mercado Pago, pagamento 77.";

test("mudar para Reembolsado avisa que o dinheiro não volta, antes e depois do envio", () => {
  for (const status of ["oversold", "paid", "shipped", "delivered"]) {
    assert.equal(moneyWarning(order(status), "refunded"), warning);
  }
  assert.equal(moneyWarning(order("oversold"), "cancelled"), warning);
  assert.equal(
    moneyWarning(order("paid", { paymentID: undefined }), "refunded"),
    "Isto não devolve o dinheiro. Devolva no Mercado Pago.",
  );
});

test("devolução de parte avisa em qualquer situação do pedido, sem dizer o valor", () => {
  const text = "Parte do dinheiro já foi devolvida no Mercado Pago. Confira o valor lá.";
  const part = { paymentID: 77, status: "approved", statusDetail: "partially_refunded" };
  for (const status of ["paid", "shipped", "delivered", "refunded", "oversold"]) {
    assert.deepEqual(moneyStatus(order(status, { attempts: [part] })), { returned: false, text });
    assert.deepEqual(moneyStatus(order(status, { statusDetail: "partially_refunded" })), { returned: false, text });
  }
  // Pagamento de outra tentativa não é o do pedido.
  assert.equal(moneyStatus(order("paid", { attempts: [{ ...part, paymentID: 78 }] })), null);
  assert.equal(moneyStatus(order("paid", { attempts: [{ ...part, statusDetail: "accredited" }] })), null);
  // Devolvido inteiro ou contestado diz mais do que "parte".
  assert.equal(moneyStatus(order("refunded", { attempts: [{ ...part, status: "refunded" }] })).returned, true);
  assert.match(moneyStatus(order("refunded", { attempts: [{ ...part, status: "charged_back" }] })).text, /contestado/);
});

test("sem aviso quando o dinheiro já voltou, o status não muda ou o pedido não foi pago", () => {
  assert.equal(moneyWarning(order("oversold", { attempts: [{ paymentID: 77, status: "refunded" }] }), "refunded"), null);
  assert.equal(moneyWarning(order("refunded"), "refunded"), null);
  assert.equal(moneyWarning(order("pending", { paymentID: undefined, status: "" }), "cancelled"), null);
  assert.equal(moneyWarning(order("paid"), "shipped"), null);
});

test("Reembolsado diz se a devolução foi vista, na situação ou nas tentativas", () => {
  for (const mp of [
    { status: "refunded" },
    { attempts: [{ paymentID: 77, status: "refunded" }] },
    { paymentID: undefined, attempts: [{ paymentID: 5, status: "refunded" }] },
  ]) {
    assert.deepEqual(moneyStatus(order("refunded", mp)), { returned: true, text: "Devolvido no Mercado Pago." });
  }
  // O 78 era um pagamento a mais: a volta dele não é a do pedido.
  for (const mp of [{}, { attempts: [{ paymentID: 77, status: "approved" }, { paymentID: 78, status: "refunded" }] }]) {
    assert.deepEqual(moneyStatus(order("refunded", mp)), {
      returned: false,
      text: "Não vimos a devolução no Mercado Pago. Confira o pagamento 77.",
    });
  }
  assert.equal(
    moneyStatus(order("refunded", { paymentID: undefined, status: undefined })).text,
    "Não vimos a devolução no Mercado Pago. Confira o pagamento.",
  );
  assert.equal(moneyStatus(order("paid")), null);
});

test("contestação no cartão não é devolução, na situação ou nas tentativas", () => {
  const contested = "Pagamento contestado no cartão. Confira no Mercado Pago, pagamento 77.";
  for (const mp of [{ status: "charged_back" }, { attempts: [{ paymentID: 77, status: "charged_back" }] }]) {
    assert.deepEqual(moneyStatus(order("refunded", mp)), { returned: false, text: contested });
    assert.equal(moneyWarning(order("oversold", mp), "refunded"), contested);
    assert.equal(moneyWarning(order("oversold", mp), "cancelled"), contested);
  }
  assert.equal(
    moneyStatus(order("refunded", { paymentID: undefined, status: "charged_back" })).text,
    "Pagamento contestado no cartão. Confira no Mercado Pago.",
  );
  // A contestação de um pagamento a mais não é a do pedido.
  assert.equal(moneyWarning(order("oversold", { attempts: [{ paymentID: 78, status: "charged_back" }] }), "refunded"), warning);
  // Contestado e depois devolvido: o dinheiro voltou.
  const both = { status: "charged_back", attempts: [{ paymentID: 77, status: "refunded" }] };
  assert.equal(moneyStatus(order("refunded", both)).returned, true);
  assert.equal(moneyWarning(order("oversold", both), "refunded"), null);
});

test("devolver ao estoque avisa do dinheiro até o Mercado Pago avisar que ele voltou", () => {
  assert.equal(stockOnly(order("delivered")), warning);
  assert.equal(stockOnly(order("refunded", { status: "refunded" })), null);
  assert.equal(
    stockOnly(order("refunded", { status: "charged_back" })),
    "Pagamento contestado no cartão. Confira no Mercado Pago, pagamento 77.",
  );
});

test("com parte já devolvida, nenhuma pergunta manda devolver de novo", () => {
  const text = "Parte do dinheiro já foi devolvida no Mercado Pago, pagamento 77. Confira o valor antes de devolver mais.";
  const part = { paymentID: 77, status: "approved", statusDetail: "partially_refunded" };
  for (const mp of [{ statusDetail: "partially_refunded" }, { attempts: [part] }]) {
    assert.equal(stockOnly(order("delivered", mp)), text);
    assert.equal(moneyWarning(order("delivered", mp), "refunded"), text);
    assert.equal(moneyWarning(order("oversold", mp), "cancelled"), text);
    // Contestado ou devolvido inteiro continua mandando.
    assert.match(stockOnly(order("delivered", { ...mp, status: "charged_back" })), /^Pagamento contestado no cartão/);
    assert.equal(stockOnly(order("refunded", { ...mp, status: "refunded" })), null);
  }
  assert.equal(
    stockOnly(order("paid", { paymentID: undefined, statusDetail: "partially_refunded" })),
    "Parte do dinheiro já foi devolvida no Mercado Pago. Confira o valor antes de devolver mais.",
  );
  assert.equal(stockOnly(order("delivered", { attempts: [{ ...part, paymentID: 78 }] })), warning);
});
