import assert from "node:assert/strict";
import { test } from "node:test";
import { paidRevenue } from "../src/revenue.ts";

const order = (status, totalBRL, vaultShip) => ({ status, totals: { totalBRL }, ...(vaultShip ? { vaultShip } : {}) });

test("frete do cofre fica fora da receita e aparece à parte", () => {
  const ship = { orders: [10], shipping: { serviceID: 17 } };
  const got = paidRevenue([
    order("vault", 80),
    order("paid", 30.1),
    order("paid", 12, ship),
    order("shipped", 0.2),
    order("delivered", 100),
  ]);
  assert.deepEqual(got, { salesBRL: 210.3, vaultFreightBRL: 12 });
});

test("pendente, cancelado e reembolsado não entram, nem como frete", () => {
  const ship = { orders: [10], shipping: { serviceID: 17 } };
  const got = paidRevenue([
    order("pending", 50),
    order("cancelled", 50),
    order("refunded", 12, ship),
    order("pending", 12, ship),
  ]);
  assert.deepEqual(got, { salesBRL: 0, vaultFreightBRL: 0 });
});
