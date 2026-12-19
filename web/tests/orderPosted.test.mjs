import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { POSTED_LATE_DAYS, postedAge } from "../src/orderAddress.ts";

// Lote 261 (G802). Pedido de exemplo (dados inventados).
const mail = { serviceID: 1, serviceName: "PAC", company: "Correios" };
const order = (o) => ({ status: "shipped", shipping: mail, shippedAt: "2026-12-01T10:00:00-03:00", ...o });
const age = (shippedAt, now) => postedAge(order({ shippedAt }), new Date(now));
const page = readFileSync(new URL("../src/components/PedidosPage.tsx", import.meta.url), "utf8");

test("G802: o prazo é o do pedido de avaliação sem entrega marcada (10 dias)", () => {
  const review = readFileSync(new URL("../../internal/postsale/review.go", import.meta.url), "utf8");
  assert.match(review, /ReviewAfterPosting = 10 \* 24 \* time\.Hour/);
  assert.equal(POSTED_LATE_DAYS, 10);
});

test("G802: a idade do envio conta pelo dia de Brasília e fica amarela depois de 10 dias", () => {
  assert.deepEqual(age("2026-12-19T09:00:00-03:00", "2026-12-19T23:00:00-03:00"), { text: "Postado hoje", late: false });
  assert.deepEqual(age("2026-12-18T23:30:00-03:00", "2026-12-19T00:10:00-03:00"), { text: "Postado há 1 dia", late: false });
  assert.deepEqual(age("2026-12-09T10:00:00-03:00", "2026-12-19T09:00:00-03:00"), { text: "Postado há 10 dias", late: false });
  assert.deepEqual(age("2026-12-08T10:00:00-03:00", "2026-12-19T09:00:00-03:00"), { text: "Postado há 11 dias", late: true });
});

test("G802: só em Enviados, só entrega, e sem data não inventa", () => {
  const now = new Date("2026-12-19T09:00:00-03:00");
  for (const status of ["paid", "delivered", "pending", "cancelled", "refunded"]) {
    assert.equal(postedAge(order({ status }), now), null, status);
  }
  assert.equal(postedAge(order({ shipping: { serviceID: -1, serviceName: "", company: "" } }), now), null);
  assert.equal(postedAge(order({ shippedAt: "0001-01-01T00:00:00Z" }), now), null);
  assert.equal(postedAge(order({ shippedAt: "" }), now), null);
});

test("G802: a idade aparece na coluna Status e no celular, em amarelo só atrasado", () => {
  const lines = page.slice(page.indexOf("const statusLines = ("), page.indexOf("const rowNotes"));
  assert.match(lines, /\{posted && \(/);
  assert.match(lines, /posted\.late \? "text-amber-300" : "text-slate-400"/);
  // statusLines entra no bloco do celular e na coluna Status.
  assert.equal(page.split("{statusLines}").length - 1, 2);
});

test("G802: o botão copia só o código do rastreio, sem abrir o pedido", () => {
  assert.match(page, /\{order\.trackingCode \? <TrackingCopy code=\{order\.trackingCode\} \/> : "—"\}/);
  const fn = page.slice(page.indexOf("function TrackingCopy"), page.indexOf("function BoxNote"));
  assert.match(fn, /e\.stopPropagation\(\);\s*void copy\(code\.trim\(\)\);/);
  assert.match(fn, /aria-label="Copiar rastreio"/);
  // Nenhum botão que mude o pedido: nada de updateOrder nem marcar Entregue aqui.
  assert.doesNotMatch(fn, /updateOrder|delivered/);
});
