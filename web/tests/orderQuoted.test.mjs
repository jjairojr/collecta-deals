import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { quotedLine } from "../src/orderAddress.ts";

// Lote 261 (G803). Pedido de exemplo (dados inventados).
const ship = (s) => ({ shipping: { serviceID: 1, serviceName: "PAC", company: "Correios", priceBRL: 0, deliveryDays: 7, ...s } });
const line = (s) => quotedLine(ship(s)).replaceAll(" ", " ");

test("G803: o cotado mostra valor, serviço e prazo gravados no pedido", () => {
  assert.equal(line({ costBRL: 23.45 }), "Cotado: R$ 23,45, Correios PAC, prazo 7 dias");
  assert.equal(line({ costBRL: 31.9, priceBRL: 31.9, deliveryDays: 1, serviceName: "SEDEX" }), "Cotado: R$ 31,90, Correios SEDEX, prazo 1 dia");
  assert.equal(line({ costBRL: 18, deliveryDays: 0, company: "" }), "Cotado: R$ 18,00, PAC");
});

test("G803: sem custo gravado, retirada ou pedido junto, a linha não aparece", () => {
  assert.equal(line({}), "");
  assert.equal(line({ costBRL: 0 }), "");
  assert.equal(line({ serviceID: -1, costBRL: 10 }), "");
  assert.equal(line({ serviceID: -2, costBRL: 10 }), "");
});

test("G803: lê o campo que o servidor já manda, sem campo novo", () => {
  const go = readFileSync(new URL("../../internal/orders/orders.go", import.meta.url), "utf8");
  assert.match(go, /CostBRL\s+float64 `json:"costBRL,omitempty"`/);
  const page = readFileSync(new URL("../src/components/PedidosPage.tsx", import.meta.url), "utf8");
  assert.match(page, /\{quoted && <p className="text-\[11px\] text-slate-400">\{quoted\}<\/p>\}/);
});
