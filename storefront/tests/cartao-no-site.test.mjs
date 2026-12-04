import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

const { cardPayBody, cardOutcome, challengeDone } = await import("../lib/card-in-site.ts");

test("o envio leva só o token e o que o servidor usa", () => {
  const body = cardPayBody(
    {
      token: "tok",
      payment_method_id: "master",
      issuer_id: 24,
      installments: 3,
      payer: { email: "x@y.z", identification: { type: "CPF", number: "12345678909" } },
      card_number: "nunca",
    },
    "armor.1",
  );
  assert.deepEqual(body, {
    token: "tok",
    paymentMethodId: "master",
    issuerId: "24",
    installments: 3,
    identification: { type: "CPF", number: "12345678909" },
    deviceId: "armor.1",
  });
  assert.equal(cardPayBody({}, "").installments, 1);
});

test("aprovado vai ao pedido; desafio do banco abre no site", () => {
  assert.deepEqual(cardOutcome(200, { status: "approved", paymentId: 1 }), { kind: "paid" });
  assert.deepEqual(cardOutcome(200, { status: "pending", paymentId: 9, challenge: { url: "https://acs", creq: "c" } }), {
    kind: "challenge",
    url: "https://acs",
    creq: "c",
    paymentId: 9,
  });
  assert.deepEqual(cardOutcome(200, { status: "in_process", paymentId: 9 }), { kind: "waiting", paymentId: 9 });
});

test("recusa deixa tentar de novo com a causa em português", () => {
  const r = cardOutcome(200, { status: "rejected", statusDetail: "cc_rejected_high_risk" });
  assert.equal(r.kind, "retry");
  assert.match(r.message, /segurança/);
  assert.match(cardOutcome(200, { status: "rejected", statusDetail: "desconhecido" }).message, /recusado/);
  assert.equal(cardOutcome(422, {}).kind, "retry");
});

test("limite, pedido fechado ou falha mandam para a página do Mercado Pago", () => {
  for (const code of [429, 409, 404, 502, 599]) {
    assert.equal(cardOutcome(code, {}).kind, "fallback", String(code));
  }
});

test("fim do 3DS só com status COMPLETE", () => {
  assert.equal(challengeDone({ status: "COMPLETE" }), true);
  assert.equal(challengeDone({ status: "x" }), false);
  assert.equal(challengeDone("COMPLETE"), false);
  assert.equal(challengeDone(null), false);
});
