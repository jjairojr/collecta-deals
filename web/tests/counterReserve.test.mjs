import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
after(() => vite.close());
const { orderList, reservedOrders, reservedWarning, siteNote } = await vite.ssrLoadModule("/src/counterReserve.ts");
const { ApiError } = await vite.ssrLoadModule("/src/errors.ts");

const conflict = (data) => new ApiError(409, "Reservado no site para o pedido #12.", data);

test("lê os pedidos só do 409 de item reservado, em ordem crescente", () => {
  assert.deepEqual(reservedOrders(conflict({ motivo: "reservado_no_site", pedidos: [124, 123] })), [123, 124]);
  assert.equal(reservedOrders(conflict({ motivo: "outro", pedidos: [1] })), null);
  assert.equal(reservedOrders(conflict({ motivo: "reservado_no_site", pedidos: [] })), null);
  assert.equal(reservedOrders(conflict(undefined)), null);
  assert.equal(reservedOrders(new ApiError(400, "x", { motivo: "reservado_no_site", pedidos: [1] })), null);
  assert.equal(reservedOrders(new Error("x")), null);
});

test("lista de pedidos: até 3 por extenso, depois e mais N", () => {
  assert.equal(orderList([123]), "#123");
  assert.equal(orderList([123, 124]), "#123 e #124");
  assert.equal(orderList([123, 124, 125]), "#123, #124 e #125");
  assert.equal(orderList([123, 124, 125, 126]), "#123, #124 e mais 2");
});

test("aviso do balcão, na venda e na baixa", () => {
  assert.deepEqual(reservedWarning([123], false), {
    title: "Reservado no site para o pedido #123.",
    detail: "Se vender aqui, esse pedido fica sem o item.",
    confirm: "Vender mesmo assim",
  });
  assert.deepEqual(reservedWarning([123, 124], true), {
    title: "Reservado no site para os pedidos #123 e #124.",
    detail: "Se der baixa aqui, falta o item para pelo menos um deles.",
    confirm: "Dar baixa mesmo assim",
  });
});

test("2ª linha da nota de venda feita", () => {
  assert.equal(siteNote(undefined), undefined);
  assert.equal(siteNote([]), undefined);
  assert.equal(
    siteNote([123]),
    'O pedido #123 do site ficou com a nota "item vendido no balcão". Se for pago, vai para Pedidos › Problemas.',
  );
  assert.equal(
    siteNote([123, 124]),
    'Os pedidos #123 e #124 do site ficaram com a nota "item vendido no balcão". Os que forem pagos vão para Pedidos › Problemas.',
  );
  assert.equal(
    siteNote([123, 124, 125, 126]),
    'Os pedidos #123, #124 e mais 2 do site ficaram com a nota "item vendido no balcão". Os que forem pagos vão para Pedidos › Problemas.',
  );
});
