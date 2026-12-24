import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// G916 (CEO, 23/12): "Quem recebe" com um só valor, 80 letras no site e no servidor
// (internal/orders/orders.go, MaxRecipientLen = 80). 80 passa, 81 não chega ao servidor.
const { MAX_RECIPIENT_LEN, otherRecipient } = await import("../lib/checkout.ts");
const { cleanDraft } = await import("../lib/checkout-draft.ts");

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const ler = (f) => readFileSync(path.join(raiz, f), "utf8");

// Nome de exemplo com acento, com o tamanho pedido em letras.
const nome = (n) => `Conceição ${"a".repeat(n - "Conceição ".length)}`;
const rascunho = (recipient) =>
  cleanDraft({
    v: 1,
    lines: [{ sku: "a", qty: 1 }],
    buyer: { name: "Ana Souza", email: "ana@exemplo.com", phone: "62999998888", cpf: "" },
    mode: "ship",
    address: { cep: "74000000", street: "Rua 1", number: "10", complement: "", district: "Centro", city: "Goiânia", state: "GO", recipient },
  });

test("G916: Quem recebe vai até 80 letras, o mesmo número do servidor", () => {
  assert.equal(MAX_RECIPIENT_LEN, 80);
  const view = ler("components/checkout/CheckoutView.tsx");
  const at = view.indexOf('name="recipient"');
  const field = view.slice(view.lastIndexOf("<Field", at), view.indexOf("/>", at));
  assert.match(field, /maxLength=\{MAX_RECIPIENT_LEN\}/);
  assert.doesNotMatch(view, /maxLength=\{60\}/);
});

test("G916: 80 letras passam inteiras; 81 nunca vão ao servidor", () => {
  const oitenta = nome(80);
  assert.equal(Array.from(oitenta).length, 80);
  // 80 passa: o campo, o rascunho e o pedido levam o nome inteiro.
  assert.equal(otherRecipient(oitenta, "Ana Souza"), oitenta);
  assert.equal(rascunho(oitenta).address.recipient, oitenta);
  // 81 não passa: o rascunho volta com 80, como o campo, e o servidor não recusa o pedido.
  const back = rascunho(nome(81)).address.recipient;
  assert.equal(back, oitenta);
  assert.ok(Array.from(back).length <= MAX_RECIPIENT_LEN);
});
