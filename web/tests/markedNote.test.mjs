import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { default: MarkedNote } = await vite.ssrLoadModule("/src/components/MarkedNote.tsx");
const { markTogether, marksOut } = await vite.ssrLoadModule("/src/orderPosting.ts");
const { ApiError } = await vite.ssrLoadModule("/src/errors.ts");

const pickup = { serviceID: -1, serviceName: "Retirar em mãos", company: "Goiânia" };
const order = (number, more = {}) => ({
  id: `o${number}`,
  number,
  status: "shipped",
  lines: [],
  buyer: { name: "Cliente Exemplo" },
  shipping: { serviceID: 2, serviceName: "SEDEX", company: "Correios" },
  trackingCode: "AA123456789BR",
  ...more,
});
const joined = (number, base, more = {}) =>
  order(number, { trackingCode: "", shipping: { serviceID: -2, serviceName: "Junto com outro pedido", company: "Collecta", joinOrder: base }, ...more });

const note = (ids, orders) => {
  const html = renderToStaticMarkup(h(MarkedNote, { ids, orders, onOpen: () => {} }));
  return { html, text: html.replace(/<p>|<\/?span[^>]*>/g, "").replace(/<[^>]+>/g, "|").replace(/\|+/g, "|").replace(/^\||\|$/g, "") };
};

test("a faixa diz número, nome, serviço e código, com o atalho para abrir", () => {
  assert.equal(note(["o208"], [order(207), order(208)]).text, "#208 enviado, Cliente Exemplo. SEDEX · AA123456789BR|Abrir o #208");
});

test("dois na mesma caixa aparecem juntos, com o serviço e o código de quem levou", () => {
  const { text } = note(["o213", "o217"], [joined(217, 213), order(213)]);
  assert.equal(text, "#213 e #217 enviados, Cliente Exemplo. SEDEX · AA123456789BR|Abrir o #213");
});

test("sem código diz sem rastreio, e retirada diz retirado, sem serviço", () => {
  assert.equal(note(["o1"], [order(1, { trackingCode: "" })]).text, "#1 enviado, Cliente Exemplo. SEDEX · sem rastreio|Abrir o #1");
  assert.equal(note(["o2"], [order(2, { status: "delivered", shipping: pickup, trackingCode: "" })]).text, "#2 retirado, Cliente Exemplo.|Abrir o #2");
});

test("o leitor de tela já tem a caixa antes do primeiro aviso, e ela começa vazia", () => {
  assert.match(note([], [order(1)]).html, /^<div role="status" class="sr-only"><\/div>$/);
  assert.match(note(["o1"], [order(1)]).html, /^<div role="status" class="sticky /);
});

test("pedido que voltou para a loja sai da faixa", () => {
  assert.equal(note(["o1"], [order(1, { status: "paid" })]).text, "");
  assert.match(note(["o1", "o2"], [order(1), joined(2, 1, { status: "paid" })]).text, /^#1 enviado,/);
});

test("só marcar a saída ou a retirada acende a faixa", () => {
  const paid = order(1, { status: "paid" });
  assert.equal(marksOut(paid, "shipped"), true);
  assert.equal(marksOut(paid, undefined), false);
  assert.equal(marksOut(paid, "refunded"), false);
  assert.equal(marksOut(order(1), "delivered"), false);
  assert.equal(marksOut(order(1, { shipping: pickup }), "delivered"), true);
});

test("se um dos dois falhar, a faixa só cita o que o servidor gravou", async () => {
  const base = order(213, { status: "paid", trackingCode: "" });
  const rider = joined(217, 213, { status: "paid" });
  const sent = { status: "shipped", trackingCode: "AA123456789BR" };
  const mark = async (fails) => {
    let orders = [base, rider];
    const went = [];
    const calls = [];
    const save = async (id, patch) => {
      calls.push([id, patch]);
      if (id === fails) {
        throw new ApiError(500, "O servidor não respondeu.");
      }
      return { ...orders.find((o) => o.id === id), ...patch };
    };
    const put = (o) => {
      orders = orders.map((was) => (was.id === o.id ? o : was));
      went.push(o.id);
    };
    const error = await markTogether(base, sent, "shipped", [rider], save, put).then(
      (o) => (put(o), ""),
      (err) => err.message,
    );
    return { calls, error, text: note(went, orders).text };
  };

  const baseFails = await mark("o213");
  assert.equal(baseFails.text, "#217 enviado, Cliente Exemplo. Junto com o #213 · sem rastreio|Abrir o #217");
  assert.match(baseFails.error, /^Marcado como enviado: #217\. Falta: #213\./);
  const riderFails = await mark("o217");
  assert.equal(riderFails.text, "");
  assert.match(riderFails.error, /^Falta: #217 e #213\./);
  // Quem vai junto entra só com o status: o código é da caixa, e fica no pedido que a leva.
  assert.deepEqual((await mark("")).calls, [["o217", { status: "shipped" }], ["o213", sent]]);
});
