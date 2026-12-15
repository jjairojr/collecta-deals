import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { default: PostBox } = await vite.ssrLoadModule("/src/components/PostBox.tsx");
const { oldestPaidFirst, paidWait } = await vite.ssrLoadModule("/src/orderPosting.ts");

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

// Meio-dia em Brasília.
const noon = (day) => new Date(`${day}T15:00:00Z`);
const paidOn = (day, more) => order(1, { paidAt: noon(day).toISOString(), ...more });

test("em A enviar, quem pagou primeiro vem primeiro (G728)", () => {
  const list = [
    order(220, { paidAt: "2026-12-15T10:00:00Z", createdAt: "2026-12-01T10:00:00Z" }),
    order(219, { paidAt: "2026-12-14T10:00:00Z" }),
    order(206, { paidAt: "2026-12-11T10:00:00Z" }),
    order(205, { paidAt: "2026-12-14T10:00:00Z" }),
  ];
  assert.deepEqual(oldestPaidFirst(list).map((o) => o.number), [206, 205, 219, 220]);
  assert.deepEqual(list.map((o) => o.number), [220, 219, 206, 205]);
});

test("100 pedidos em A enviar saem todos, do pago há mais tempo ao mais novo", () => {
  const list = Array.from({ length: 100 }, (_, i) =>
    order(i + 1, { paidAt: new Date(Date.UTC(2026, 11, 1) + ((i * 37) % 100) * 3_600_000).toISOString() }),
  );
  const times = oldestPaidFirst(list).map((o) => Date.parse(o.paidAt));
  assert.equal(new Set(times).size, 100);
  assert.deepEqual(times, [...times].sort((a, b) => a - b));
});

test("Pago há N dias conta o dia de Brasília e amarela depois de 1 dia útil", () => {
  const wait = (paid, now) => paidWait(paidOn(paid), noon(now));
  assert.deepEqual(wait("2026-12-15", "2026-12-15"), { text: "Pago hoje", late: false });
  assert.deepEqual(wait("2026-12-14", "2026-12-15"), { text: "Pago há 1 dia", late: false });
  assert.deepEqual(wait("2026-12-11", "2026-12-15"), { text: "Pago há 4 dias", late: true });
  // 23h59 de segunda em Brasília já é terça em UTC.
  assert.equal(paidWait(order(1, { paidAt: "2026-12-15T02:59:00Z" }), noon("2026-12-15")).text, "Pago há 1 dia");
});

test("pago na sexta e visto na segunda ainda está no prazo; na terça, não", () => {
  assert.deepEqual(paidWait(paidOn("2026-12-11"), noon("2026-12-14")), { text: "Pago há 3 dias", late: false });
  assert.equal(paidWait(paidOn("2026-12-11"), noon("2026-12-15")).late, true);
});

test("25/12 e 01/01 não contam como dia útil", () => {
  assert.deepEqual(paidWait(paidOn("2026-12-24"), noon("2026-12-28")), { text: "Pago há 4 dias", late: false });
  assert.equal(paidWait(paidOn("2026-12-24"), noon("2026-12-29")).late, true);
  assert.equal(paidWait(paidOn("2026-12-31"), noon("2027-01-04")).late, false);
  assert.equal(paidWait(paidOn("2026-12-31"), noon("2027-01-05")).late, true);
});

test("pré-venda de data futura não amarela; no dia dela e sem a unidade no pedido, sim", () => {
  const now = noon("2026-12-15");
  const late = (lines) => paidWait(paidOn("2026-12-01", { lines }), now).late;
  assert.equal(late([line("a"), line("b", { shipsFrom: "2026-12-28" })]), false);
  assert.equal(late([line("b", { shipsFrom: "2026-12-15" })]), true);
  const back = { returns: [{ id: "r", at: "2026-12-10T10:00:00Z", units: 1, live: true }] };
  assert.equal(late([line("a"), line("b", { shipsFrom: "2026-12-28", ...back })]), true);
});

test("retirada, pedido já enviado e pedido sem a hora do pagamento não têm a linha", () => {
  const now = noon("2026-12-15");
  assert.equal(paidWait(paidOn("2026-12-01", { shipping: { serviceID: -1 } }), now), null);
  assert.equal(paidWait(paidOn("2026-12-01", { status: "shipped" }), now), null);
  assert.equal(paidWait(order(1, { paidAt: "0001-01-01T00:00:00Z" }), now), null);
});
