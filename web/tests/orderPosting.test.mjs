import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { default: PostBox } = await vite.ssrLoadModule("/src/components/PostBox.tsx");

const line = (sku, more = {}) => ({ sku, game: "pokemon", name: sku, qty: 1, unitBRL: 10, ...more });
const order = (number, more = {}) => ({
  id: `o${number}`,
  number,
  status: "paid",
  lines: [line("a")],
  buyer: { name: "Cliente Exemplo", email: "cliente@exemplo.test", phone: "62900000000", cpf: "11111111111" },
  address: { cep: "01001000", city: "São Paulo", state: "SP" },
  shipping: { serviceID: 1, serviceName: "PAC", company: "Correios" },
  paidAt: "2026-12-15T15:00:00Z",
  ...more,
});

const box = (o, more = {}) => {
  const html = renderToStaticMarkup(
    h(PostBox, { order: o, tracking: "", busy: false, onType: () => {}, onSend: () => {}, ...more }),
  );
  return { html, text: html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() };
};
// O que o quadro manda gravar ao enviar o formulário, pelo botão ou pelo Enter.
const submit = (o, tracking, busy = false) => {
  const sent = [];
  PostBox({ order: o, tracking, busy, onType: () => {}, onSend: (p) => sent.push(p) }).props.onSubmit({ preventDefault() {} });
  return sent;
};

test("o quadro Postar diz serviço, número e nome junto do botão (G727)", () => {
  assert.equal(box(order(208)).text, "Postar por PAC · Correios Rastreio do #208, Cliente Exemplo Marcar #208 enviado");
  assert.equal(
    box(order(208, { status: "shipped", trackingCode: "AA123456789BR" })).text,
    "Postado por PAC · Correios Rastreio do #208, Cliente Exemplo Atualizar rastreio",
  );
  assert.match(box(order(208)).html, /<button type="submit"/);
});

test("com outra pessoa recebendo, o rótulo tem o nome de quem recebe", () => {
  const gift = order(209, { address: { cep: "01001000", city: "São Paulo", state: "SP", recipient: " Quem Recebe " } });
  assert.match(box(gift).text, /Rastreio do #209, Quem Recebe Marcar/);
});

test("o pedido que vai na caixa de outro não manda postar", () => {
  const joined = order(217, { shipping: { serviceID: -2, serviceName: "Juntar com outro pedido", company: "Collecta", joinOrder: 213 } });
  assert.match(box(joined).text, /^Junto com o pedido #213 Rastreio do #217/);
});

test("o Enter grava o mesmo que o botão, e só em pedido pago, enviado ou entregue", () => {
  assert.deepEqual(submit(order(1), "aa 123 456 789 br"), [{ status: "shipped", trackingCode: "AA123456789BR" }]);
  assert.deepEqual(submit(order(1), ""), [{ status: "shipped", trackingCode: "" }]);
  assert.deepEqual(submit(order(1, { status: "delivered" }), "X"), [{ trackingCode: "X" }]);
  assert.deepEqual(submit(order(1), "X", true), []);
  for (const status of ["pending", "cancelled", "oversold", "refunded", "expired", "failed"]) {
    assert.deepEqual(submit(order(1, { status }), "X"), []);
    assert.match(box(order(1, { status })).text, /^PAC · Correios/);
  }
});

test("o erro de gravar aparece dentro do quadro", () => {
  assert.match(box(order(1), { children: "não gravou" }).html, /não gravou<\/form>$/);
});
