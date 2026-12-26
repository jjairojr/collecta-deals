import assert from "node:assert/strict";
import { test } from "node:test";
import { addBusinessDays, byPostDeadline, postBy, postDeadline, promisedBy } from "../src/postDeadline.ts";

// Pedidos de exemplo (dados inventados). Horas em UTC: Brasília é UTC-3.
const PAC = { serviceID: 1, serviceName: "PAC", company: "Correios", priceBRL: 0, deliveryDays: 5 };
const order = (over = {}) => ({
  id: over.id ?? "x",
  status: "paid",
  shipping: PAC,
  lines: [{ sku: "a", name: "Booster", qty: 1, unitBRL: 55.9 }],
  createdAt: over.paidAt ?? "2026-12-21T15:00:00Z",
  paidAt: "2026-12-21T15:00:00Z",
  ...over,
});
const at = (iso) => new Date(iso);

test("pago no domingo: posta até terça, os 2 dias úteis do site", () => {
  const o = order({ paidAt: "2026-12-20T18:00:00Z" });
  assert.equal(postBy(o), "2026-12-22");
  assert.equal(postDeadline(o, at("2026-12-20T19:00:00Z")).line, "Postar até ter, 22/12");
});

test("o prazo de postar é o do site: 2 dias úteis, não 1", () => {
  // Pago seg 21/12: o 1 dia útil antigo dava ter 22/12.
  assert.equal(postBy(order()), "2026-12-23");
  assert.equal(postDeadline(order(), at("2026-12-22T16:00:00Z")).late, false);
});

test("o dia é o de Brasília: pago domingo às 22h30 não conta como segunda", () => {
  assert.equal(postBy(order({ paidAt: "2026-12-21T01:30:00Z" })), "2026-12-22");
});

test("véspera de feriado: 25/12 e 01/01 não contam, nem o fim de semana", () => {
  assert.equal(postBy(order({ paidAt: "2026-12-24T15:00:00Z" })), "2026-12-29");
  assert.equal(postBy(order({ paidAt: "2026-12-31T15:00:00Z" })), "2027-01-05");
  assert.equal(addBusinessDays("2026-12-23", 1), "2026-12-24");
});

test("pré-venda: posta na data de saída, quando ela vem depois", () => {
  const lines = [
    { sku: "a", name: "Booster", qty: 1, unitBRL: 55.9 },
    { sku: "b", name: "Caixa", qty: 1, unitBRL: 900, shipsFrom: "2027-01-08" },
  ];
  const o = order({ paidAt: "2026-12-21T15:00:00Z", lines });
  assert.equal(postBy(o), "2027-01-08");
  assert.equal(postDeadline(o, at("2026-12-21T16:00:00Z")).line, "Postar até sex, 08/01");
  // Saída que já passou no pagamento não empurra: valem os 2 dias úteis.
  assert.equal(postBy(order({ lines: [{ ...lines[1], shipsFrom: "2026-12-01" }] })), "2026-12-23");
  // Com a pré-venda vencida no checkout, o site não mostrou data, e aqui também não há.
  assert.equal(promisedBy(order({ lines: [{ ...lines[1], shipsFrom: "2026-12-01" }] })), undefined);
});

test("pedido atrasado: o prazo passou e a linha diz Atrasado", () => {
  // Pago ter 15/12 23h47, ainda não postado na sex 18/12.
  const o = order({ paidAt: "2026-12-16T02:47:00Z" });
  assert.equal(postBy(o), "2026-12-17");
  const late = postDeadline(o, at("2026-12-18T15:16:00Z"));
  assert.equal(late.late, true);
  assert.equal(late.line, "Postar até qui, 17/12");
  const today = postDeadline(o, at("2026-12-17T20:00:00Z"));
  assert.equal(today.late, false);
  assert.equal(today.line, "Postar hoje");
});

test("a previsão é a que o cliente viu no checkout, pela conta do site", () => {
  // SEDEX de 2 dias pedido na seg 21/12: posta até qua 23/12, chega seg 28/12 (25/12 não conta).
  const sedex = order({ shipping: { ...PAC, serviceName: "SEDEX", deliveryDays: 2 } });
  const d = postDeadline(sedex, at("2026-12-21T16:00:00Z"));
  assert.equal(d.promised, "Previsão seg, 28/12");
  // PAC de 5 dias no mesmo dia: 24, 28, 29, 30 e 31/12.
  const pac = postDeadline(order(), at("2026-12-21T16:00:00Z"));
  assert.equal(pac.promised, "Previsão qui, 31/12");
  // A previsão conta do dia do pedido, mesmo com o Pix pago no dia seguinte.
  const nextDay = order({ shipping: sedex.shipping, createdAt: "2026-12-21T23:00:00Z", paidAt: "2026-12-22T12:00:00Z" });
  assert.equal(promisedBy(nextDay), "2026-12-28");
  assert.equal(postBy(nextDay), "2026-12-24");
  // Sem prazo na cotação, nenhuma previsão.
  assert.equal(postDeadline(order({ shipping: { ...PAC, deliveryDays: 0 } }), at("2026-12-21T16:00:00Z")).promised, "");
});

test("sem selo de Natal: o prazo só tem a linha, o Atrasado e a previsão", () => {
  // O #9102 dos prints: SEDEX de 2 dias pago ter 15/12 23h47, postar até 17/12, previsão 21/12.
  const o = order({
    shipping: { ...PAC, serviceName: "SEDEX", deliveryDays: 2 },
    createdAt: "2026-12-16T02:45:00Z",
    paidAt: "2026-12-16T02:47:00Z",
  });
  const late = postDeadline(o, at("2026-12-21T14:00:00Z"));
  assert.deepEqual(late, { by: "2026-12-17", line: "Postar até qui, 17/12", late: true, promised: "Previsão seg, 21/12" });
  // Antes de 24/12, no prazo e com previsão até 24/12: nada a mais.
  const onTime = postDeadline(o, at("2026-12-16T20:00:00Z"));
  assert.deepEqual(Object.keys(onTime).sort(), ["by", "late", "line", "promised"]);
  assert.equal(onTime.late, false);
});

test("retirada, pedido que vai junto, não pago ou sem hora do pagamento: sem prazo", () => {
  const now = at("2026-12-21T16:00:00Z");
  assert.equal(postDeadline(order({ shipping: { ...PAC, serviceID: -1 } }), now), null);
  assert.equal(postDeadline(order({ shipping: { ...PAC, serviceID: -2, joinOrder: 10 } }), now), null);
  assert.equal(postDeadline(order({ status: "shipped" }), now), null);
  assert.equal(postDeadline(order({ status: "pending" }), now), null);
  assert.equal(postDeadline(order({ paidAt: "0001-01-01T00:00:00Z" }), now), null);
});

test("A enviar: o mais urgente no topo, retirada e junto no fim, na ordem de antes", () => {
  const newest = [
    order({ id: "pac-18", paidAt: "2026-12-18T23:10:00Z" }),
    order({ id: "pickup", paidAt: "2026-12-17T15:00:00Z", shipping: { ...PAC, serviceID: -1 } }),
    order({ id: "sedex-17b", paidAt: "2026-12-17T20:00:00Z" }),
    order({ id: "sedex-17a", paidAt: "2026-12-17T13:00:00Z" }),
    order({ id: "join", paidAt: "2026-12-16T15:00:00Z", shipping: { ...PAC, serviceID: -2 } }),
    order({ id: "late", paidAt: "2026-12-16T02:47:00Z" }),
  ];
  assert.deepEqual(
    byPostDeadline(newest).map((o) => o.id),
    ["late", "sedex-17a", "sedex-17b", "pac-18", "pickup", "join"],
  );
  // O pedido aberto que acabou de ser marcado enviado não pula de lugar.
  const marked = newest.map((o) => (o.id === "sedex-17a" ? { ...o, status: "shipped" } : o));
  assert.deepEqual(
    byPostDeadline(marked).map((o) => o.id),
    ["late", "sedex-17a", "sedex-17b", "pac-18", "pickup", "join"],
  );
});

// G955: as retiradas vinham da mais nova para a mais velha, e a que esperava há 4 dias
// era a última linha da página.
test("A enviar: retiradas da mais velha para a mais nova, depois de quem posta", () => {
  const pickup = (id, paidAt) => order({ id, paidAt, shipping: { ...PAC, serviceID: -1 } });
  const newest = [
    pickup("pickup-22", "2026-12-22T11:00:00Z"),
    order({ id: "join", paidAt: "2026-12-21T15:00:00Z", shipping: { ...PAC, serviceID: -2 } }),
    order({ id: "pac-21", paidAt: "2026-12-21T12:00:00Z" }),
    pickup("pickup-20", "2026-12-20T18:00:00Z"),
    order({ id: "no-time", paidAt: "", shipping: { ...PAC, serviceID: -1 } }),
    pickup("pickup-18", "2026-12-18T09:00:00Z"),
  ];
  assert.deepEqual(
    byPostDeadline(newest).map((o) => o.id),
    ["pac-21", "pickup-18", "pickup-20", "pickup-22", "join", "no-time"],
  );
});

// QA 20/12: a 1024 com o menu aberto a coluna Frete sai da caixa da tabela. O prazo fica
// na célula do comprador até xl (1280) e só passa para a coluna Frete a partir dela.
test("prazo de postar fica no comprador até xl e na coluna Frete só a partir de xl", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../src/components/PedidosPage.tsx", import.meta.url), "utf8");
  const uses = src.match(/<PostDeadlineLines deadline=\{deadline\} className="[^"]*"/g) ?? [];
  assert.deepEqual(uses.map((u) => u.match(/className="([^"]*)"/)[1]).sort(), ["hidden xl:block", "xl:hidden"]);
});
