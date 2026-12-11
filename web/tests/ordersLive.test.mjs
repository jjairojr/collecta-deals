import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";
import { ordersReader } from "../src/ordersReader.ts";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error", optimizeDeps: { noDiscovery: true } });
after(() => vite.close());
const { isNewOrder, newestPaid } = await vite.ssrLoadModule("/src/orderAlerts.ts");

const at = (minute) => `2026-12-11T12:${String(minute).padStart(2, "0")}:00Z`;

test("leitura que começou antes de uma gravação não desfaz o que foi gravado", async () => {
  const answers = [];
  const seen = [];
  const read = ordersReader(
    () => new Promise((resolve, reject) => answers.push({ resolve, reject })),
    (v) => seen.push(v),
    (e) => seen.push(e),
  );
  const old = read();
  const fresh = read();
  answers[1].resolve("enviado");
  await fresh;
  answers[0].resolve("pago");
  await old;
  assert.deepEqual(seen, ["enviado"]);

  const late = read();
  const good = read();
  answers[3].resolve("ok");
  await good;
  answers[2].reject("sem rede");
  await late;
  assert.deepEqual(seen, ["enviado", "ok"]);
});

test("pago depois da última leitura continua Novo, mesmo com a tela aberta", () => {
  const shown = [
    { status: "paid", paidAt: at(10) },
    { status: "shipped", paidAt: at(30) },
    { status: "pending", paidAt: "0001-01-01T00:00:00Z" },
  ];
  const seen = newestPaid(shown);
  assert.equal(seen, Date.parse(at(10)));
  assert.equal(isNewOrder(shown[0], seen), false);
  assert.equal(isNewOrder({ status: "paid", paidAt: at(11) }, seen), true);
  assert.equal(newestPaid([]), 0);
});
