import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { createServer } from "vite";

// G729: marcar antes da data da pré-venda pergunta se o produto já chegou.
const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { leaves, markedAs, preorderAhead, preorderQuestion, togetherQuestion, waitNote } = await vite.ssrLoadModule(
  "/src/orderPosting.ts",
);
const { riderLabel } = await vite.ssrLoadModule("/src/orderShipping.ts");

// Pedidos de exemplo, com dados inventados. Brasília é UTC-3.
const PAC = { serviceID: 1, serviceName: "PAC", company: "Correios" };
const PICKUP = { serviceID: -1, serviceName: "Retirada", company: "Loja" };
const line = (shipsFrom, more = {}) => ({ sku: "a", name: "Booster", qty: 1, ...(shipsFrom ? { shipsFrom } : {}), ...more });
const order = (number, lines = [line("2027-01-15")], more = {}) => ({
  id: `o${number}`,
  number,
  status: "paid",
  shipping: PAC,
  lines,
  ...more,
});
const NOW = new Date("2026-12-22T10:00:00-03:00");

test("a pré-venda conta só com data depois de hoje, no dia de Brasília", () => {
  assert.equal(preorderAhead(order(1), NOW), "2027-01-15");
  assert.equal(preorderAhead(order(1, [line("2026-12-22")]), NOW), "");
  assert.equal(preorderAhead(order(1, [line("2026-12-21")]), NOW), "");
  assert.equal(preorderAhead(order(1, [line("")]), NOW), "");
  // 23h30 de 22/12 em Brasília já é 23/12 em UTC: a pré-venda de 23/12 ainda está por vir.
  assert.equal(preorderAhead(order(1, [line("2026-12-23")]), new Date("2026-12-22T23:30:00-03:00")), "2026-12-23");
  assert.equal(preorderAhead(order(1, [line("2026-12-23")]), new Date("2026-12-23T00:10:00-03:00")), "");
});

test("vale a última data, e a linha já devolvida não conta", () => {
  assert.equal(preorderAhead(order(1, [line("2027-01-15"), line("2027-02-01"), line("")]), NOW), "2027-02-01");
  assert.equal(preorderAhead(order(1, [line("2027-02-01"), line("2027-01-15")]), NOW), "2027-02-01");
  const back = line("2027-02-01", { returns: [{ units: 1 }] });
  assert.equal(preorderAhead(order(1, [line("2027-01-15"), back]), NOW), "2027-01-15");
});

test("só pergunta quando o pedido sai da loja", () => {
  assert.equal(leaves({ status: "paid" }, "shipped"), true);
  assert.equal(leaves({ status: "paid" }, "delivered"), true);
  assert.equal(leaves({ status: "oversold" }, "shipped"), true);
  assert.equal(leaves({ status: "shipped" }, "delivered"), false);
  assert.equal(leaves({ status: "shipped" }, "shipped"), false);
  assert.equal(leaves({ status: "paid" }, "cancelled"), false);
  assert.equal(leaves({ status: "paid" }, undefined), false);
});

test("a pergunta diz o número, a data e o que vai ser marcado; o destaque é Ainda não", () => {
  assert.deepEqual(preorderQuestion(order(208), "shipped", NOW), {
    title: "O #208 tem pré-venda de 15/01. O produto já chegou?",
    stay: "Ainda não",
    go: "Já chegou, marcar enviado",
  });
  assert.equal(preorderQuestion(order(208), "delivered", NOW).go, "Já chegou, marcar entregue");
  assert.equal(preorderQuestion(order(208, undefined, { shipping: PICKUP }), "delivered", NOW).go, "Já chegou, marcar retirado");
  assert.equal(markedAs({ shipping: PICKUP }, "shipped"), "enviado");
  assert.equal(preorderQuestion(order(208, [line("")]), "shipped", NOW), null);
});

const plain = (n, more) => order(n, [line("")], more);

test("no pacote sem pré-venda, a pergunta de quem vai junto é a de sempre", () => {
  const q = togetherQuestion({ number: 10 }, [plain(11)], "shipped", false, NOW);
  assert.equal(q.title, "O #11 vai no mesmo pacote. Marcar os dois?");
  assert.equal(q.waiting, false);
  assert.equal(q.all, "Marcar os dois");
  assert.equal(q.only, "Só o #10");
  assert.deepEqual(q.onlyRiders, []);
  assert.equal(togetherQuestion({ number: 10 }, [plain(11), plain(12)], "shipped", true, NOW).title, "#11 e #12 foram no mesmo pacote. Marcar os 3?");
});

test("quem vai junto em pré-venda: o destaque passa a ser deixar esse pedido na loja", () => {
  const q = togetherQuestion({ number: 10 }, [order(11)], "shipped", false, NOW);
  assert.equal(q.title, "O #11 tem pré-venda de 15/01. Ele já está no pacote?");
  assert.equal(q.waiting, true);
  assert.equal(q.all, "Marcar os dois");
  assert.equal(q.only, "Só o #10");
  assert.deepEqual(q.onlyRiders, []);
  assert.equal(togetherQuestion({ number: 10 }, [order(11)], "delivered", false, NOW).title, "O #11 tem pré-venda de 15/01. Ele já foi entregue junto?");
});

test("vários em pré-venda: a mesma data uma vez só, e quem não espera vai junto no Só", () => {
  const same = togetherQuestion({ number: 10 }, [order(11), order(12), plain(13)], "shipped", false, NOW);
  assert.equal(same.title, "O #11 e o #12 têm pré-venda de 15/01. Eles já estão no pacote?");
  assert.equal(same.all, "Marcar os 4");
  assert.equal(same.only, "Só #10 e #13");
  assert.deepEqual(same.onlyRiders.map((o) => o.number), [13]);
  const two = togetherQuestion({ number: 10 }, [order(11), order(12, [line("2027-02-01")])], "delivered", false, NOW);
  assert.equal(two.title, "O #11 e o #12 têm pré-venda de 15/01 e 01/02. Eles já foram entregues junto?");
  const three = togetherQuestion({ number: 10 }, [order(11), order(12), order(14)], "shipped", false, NOW);
  assert.equal(three.title, "O #11, o #12 e o #14 têm pré-venda de 15/01. Eles já estão no pacote?");
});

test("pedido junto que não está pago não muda a pergunta", () => {
  const q = togetherQuestion({ number: 10 }, [order(11, undefined, { status: "pending" })], "shipped", false, NOW);
  assert.equal(q.waiting, false);
  assert.equal(q.title, "O #11 vai no mesmo pacote. Marcar os dois?");
});

test("a lista de quem vai junto mostra a data da pré-venda", () => {
  assert.equal(waitNote(order(11), NOW), ", pré-venda 15/01");
  assert.equal(waitNote(plain(11), NOW), "");
  assert.equal(riderLabel(order(11), waitNote(order(11), NOW)), "#11 (1 item, pré-venda 15/01)");
  // O estado de quem não está pago vem antes da data.
  assert.equal(riderLabel(order(11, undefined, { status: "pending" }), ", pré-venda 15/01"), "#11 (1 item, aguardando pagamento)");
});

const page = readFileSync(new URL("../src/components/PedidosPage.tsx", import.meta.url), "utf8");

test("a tela pergunta a pré-venda antes de quem vai junto e só grava depois da última resposta", () => {
  const flow = page.slice(page.indexOf("const askLeaving = async"), page.indexOf("const patchTogether = "));
  assert.match(flow, /const leaving = leaves\(order, status\);\n\s+const early = leaving \? preorderQuestion\(order, status, now\) : null;/);
  assert.ok(flow.indexOf('about: "stop"') < flow.indexOf('about: "together"'));
  assert.match(flow, /if \(read\) \{\n\s+next\(sent, status, steps, \[\]\);/);
  assert.match(flow, /if \(together\.length > 0\) \{\n\s+patchTogether\(sent, status, together\);\n\s+\} else \{\n\s+patch\(sent\);/);
  // O rastreio com dúvida também passa pela pré-venda.
  assert.match(page, /onConfirm=\{\(\) => askLeaving\(question\.sent\)\}/);
});

test("na pergunta da pré-venda, Ainda não é o destaque e não grava nada", () => {
  const stop = page.slice(page.indexOf('question.step.about === "stop"'), page.indexOf('question.step.about === "together"'));
  assert.match(stop, /cancel=\{question\.step\.ask\.stay\}/);
  assert.match(stop, /confirm=\{question\.step\.ask\.go\}/);
  assert.match(stop, /stayFirst\n/);
  assert.match(stop, /onCancel=\{dropQuestion\}/);
  const dialog = page.slice(page.indexOf("function TogetherDialog"), page.indexOf("function BoxNote"));
  assert.match(dialog, /const \[other, main\] = ask\.waiting \? \[all, only\] : \[only, all\];/);
  assert.match(dialog, /riderLabel\(r, waitNote\(r, now\)\)/);
});
