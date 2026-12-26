import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// G1096(a), design.md:16748. Lê o código-fonte, como os outros testes de tela do painel.
const page = readFileSync(new URL("../src/components/PedidosPage.tsx", import.meta.url), "utf8");
const cityLine = "{order.address.city ? `${order.address.city} - ${order.address.state}` : serviceLabel(order)}";

// O trecho da célula do comprador: do nome até o selo do serviço.
const buyerCell = () => {
  const start = page.indexOf("{order.buyer.name}</div>");
  assert.ok(start > 0, "célula do comprador não encontrada");
  const end = page.indexOf("{badge && (", start);
  assert.ok(end > start, "selo do serviço não encontrado depois do nome");
  return page.slice(start, end);
};

test("a linha da cidade só aparece com cidade ou fora da retirada", () => {
  const cell = buyerCell();
  const at = cell.indexOf(cityLine);
  assert.ok(at > 0, "a linha da cidade sumiu da célula do comprador");
  const guard = cell.lastIndexOf("{(order.address.city || !pickup) && (", at);
  assert.ok(guard >= 0, "a linha da cidade precisa ficar dentro de (order.address.city || !pickup) &&");
  const between = cell.slice(guard, at);
  assert.ok(!between.includes(")}"), "a condição fecha antes da linha da cidade");
  assert.equal(page.split(cityLine).length - 1, 1, "a linha da cidade aparece uma vez só");
});

test("o selo do serviço segue fora da condição da cidade", () => {
  const cell = buyerCell();
  const guard = cell.indexOf("{(order.address.city || !pickup) && (");
  const close = cell.indexOf(")}", cell.indexOf(cityLine) + cityLine.length);
  assert.ok(guard >= 0 && close > guard, "condição da cidade não fecha antes do selo");
  // Depois do fechamento da condição, só sobra comentário antes do {badge && (.
  const rest = cell.slice(close + 2).replace(/\{\/\*[\s\S]*?\*\/\}/g, "").trim();
  assert.equal(rest, "", "algo além de comentário entre a condição e o selo");
  assert.ok(page.includes("const pickup = isPickup(order);"), "pickup tem de vir de isPickup");
});
