import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
after(() => vite.close());
const { confirmUndo, lotOf, undoQuestion } = await vite.ssrLoadModule("/src/undoSale.ts");

const lot = (over = {}) => ({ id: "lote", name: "Booster Exemplo", qty: 5, askBRL: 20, listed: true, realized: false, ...over });
const sale = (over = {}) => lot({ id: "venda", qty: 3, realized: true, splitFrom: "lote", ...over });
const stock = (...items) => ({ purchases: [{ items: items.slice(0, 1) }], unassigned: items.slice(1) });

test("desfazer diz quantas unidades voltam e para onde", () => {
  assert.equal(undoQuestion(sale(), lot()), "Desfazer a venda de Booster Exemplo? Voltam 3 unidades para o estoque e para o site.");
  assert.equal(undoQuestion(sale({ qty: 1 }), lot()), "Desfazer a venda de Booster Exemplo? Volta 1 unidade para o estoque e para o site.");
  assert.equal(undoQuestion(sale({ qty: 0 }), lot()), "Desfazer a venda de Booster Exemplo? Volta 1 unidade para o estoque e para o site.");
});

test("lote que o site não mostra: só o estoque", () => {
  for (const hidden of [{ listed: false }, { askBRL: 0 }, { askBRL: 20, cardBRL: 50 }]) {
    assert.equal(undoQuestion(sale(), lot(hidden)), "Desfazer a venda de Booster Exemplo? Voltam 3 unidades para o estoque.");
  }
});

test("quem manda é o lote de origem de agora; vendido inteiro ou juntado, a venda vira o lote", () => {
  const other = lot({ id: "outro" });
  assert.equal(lotOf(sale(), stock(other, lot({ listed: false }))).listed, false);
  assert.equal(lotOf(sale(), stock(lot({ listed: false }), other)).listed, false);
  assert.equal(lotOf(sale(), stock(other, lot({ realized: true }))).id, "venda");
  assert.equal(lotOf(sale(), stock(other)).id, "venda");
});

test("a pergunta lê o estoque só quando precisa, e sem ele vale o que a venda guardou", async () => {
  const asked = [];
  globalThis.confirm = (text) => asked.push(text) > 0;
  let reads = 0;
  const read = (answer) => () => {
    reads += 1;
    return answer;
  };
  assert.equal(await confirmUndo(sale(), read(Promise.resolve(stock(lot({ listed: false }))))), true);
  await confirmUndo(sale(), read(Promise.reject(new Error("sem rede"))));
  assert.equal(reads, 2);
  await confirmUndo(sale({ splitFrom: undefined }), read(null));
  assert.equal(reads, 2);
  assert.deepEqual(asked.map((t) => t.endsWith("e para o site.")), [false, true, true]);
  globalThis.confirm = () => false;
  assert.equal(await confirmUndo(sale({ splitFrom: undefined }), read(null)), false);
});
