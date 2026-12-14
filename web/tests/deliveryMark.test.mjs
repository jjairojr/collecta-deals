import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { toDeliver, deliverAllConfirm } = await vite.ssrLoadModule("/src/deliveryMark.ts");

test("conta só o que o servidor vai marcar: sem marca e com quantidade", () => {
  const items = [
    { delivered: true, qty: 3 },
    { qty: 2 },
    { delivered: false, qty: 24 },
    { delivered: false, qty: 0 },
  ];
  assert.deepEqual(toDeliver(items), { lots: 2, units: 26 });
  assert.deepEqual(toDeliver([{ delivered: true, qty: 1 }]), { lots: 0, units: 0 });
  assert.deepEqual(toDeliver([]), { lots: 0, units: 0 });
});

test("a confirmação diz quantos itens e avisa que não desfaz", () => {
  assert.equal(
    deliverAllConfirm(1, 1),
    "Marcar 1 item desta compra como entregue (1 un.)? A data de entrega fica a de hoje. Não dá para desfazer pela tela.",
  );
  assert.match(deliverAllConfirm(4, 30), /^Marcar 4 itens desta compra como entregue \(30 un\.\)\?/);
});
