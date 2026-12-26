import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { toDeliver, purchaseLots, deliverAllConfirm, deliverAllDone, deliverAllError, purchaseAgeDays } =
  await vite.ssrLoadModule("/src/deliveryMark.ts");
const { ApiError } = await vite.ssrLoadModule("/src/errors.ts");

// 13/12, fim da noite: a idade conta pelo dia, não pela hora.
const today = new Date(2026, 11, 13, 23, 50);

test("conta só o que o servidor vai marcar: sem marca e com quantidade", () => {
  const items = [
    { delivered: true, qty: 3 },
    { qty: 2 },
    { delivered: false, qty: 24 },
    { delivered: false, qty: 0 },
    { delivered: true, qty: 0 },
  ];
  assert.deepEqual(toDeliver(items), { lots: 2, units: 26, already: 1 });
  assert.deepEqual(toDeliver([{ delivered: true, qty: 1 }]), { lots: 0, units: 0, already: 1 });
  assert.deepEqual(toDeliver([]), { lots: 0, units: 0, already: 0 });
});

test("G587: compra com lote vendido conta o lote que o filtro esconde", () => {
  // O filtro padrão "Em estoque" tira o lote vendido do cartão, mas o servidor
  // marca os dois. A confirmação tem que dizer 2.
  const sold = { id: "b", status: "sold", qty: 1 };
  const held = { id: "a", status: "holding", qty: 1 };
  const all = [{ id: "c1", items: [held, sold] }, { id: "c2", items: [{ id: "x", qty: 5 }] }];
  const shown = [held];
  const pending = toDeliver(purchaseLots("c1", all, shown));
  assert.deepEqual(pending, { lots: 2, units: 2, already: 0 });
  assert.ok(deliverAllConfirm(pending, "2026-12-13", today).startsWith("Marcar 2 itens"));
  // Sem a compra na lista inteira, fica a lista do cartão.
  assert.deepEqual(purchaseLots("sumiu", all, shown), shown);
});

test("a idade da compra conta dias do calendário", () => {
  assert.equal(purchaseAgeDays("2026-12-13", today), 0);
  assert.equal(purchaseAgeDays("2026-12-06", today), 7);
  assert.equal(purchaseAgeDays("2026-12-05", today), 8);
  assert.equal(purchaseAgeDays("2026-10-24", today), 50);
  assert.equal(purchaseAgeDays("sem data", today), null);
});

test("a confirmação de compra recente traz a data e a frase de novidade", () => {
  assert.equal(
    deliverAllConfirm({ lots: 4, units: 32, already: 0 }, "2026-12-10", today),
    "Marcar 4 itens da compra de 10/12 como entregues (32 un.)?\n\n" +
      "A data de entrega fica a de hoje e não dá para desfazer pela tela. Produto que chega à loja pela 1ª vez vira novidade do cupom por 48 h.",
  );
  assert.match(
    deliverAllConfirm({ lots: 1, units: 1, already: 0 }, "2026-12-10", today),
    /^Marcar 1 item da compra de 10\/12 como entregue\?\n\n/,
  );
  assert.match(
    deliverAllConfirm({ lots: 3, units: 3, already: 1 }, "2026-12-10", today),
    /^Marcar 3 itens da compra de 10\/12 como entregues\? 1 já está entregue e não muda\.\n\n/,
  );
  assert.match(
    deliverAllConfirm({ lots: 2, units: 5, already: 2 }, "2026-12-10", today),
    /^Marcar 2 itens da compra de 10\/12 como entregues \(5 un\.\)\? 2 já estão entregues e não mudam\.\n\n/,
  );
});

test("compra de 8 dias ou mais ganha o aviso no topo e perde a frase de novidade", () => {
  const seven = deliverAllConfirm({ lots: 2, units: 2, already: 0 }, "2026-12-06", today);
  assert.doesNotMatch(seven, /Atenção/);
  assert.match(seven, /novidade do cupom por 48 h\.$/);
  assert.equal(
    deliverAllConfirm({ lots: 12, units: 30, already: 0 }, "2026-10-24", today),
    "Atenção: essa compra tem mais de 7 dias. Os itens podem aparecer como novidade no cupom por 48 h. Marque só se ela chegou agora.\n\n" +
      "Marcar 12 itens da compra de 24/10 como entregues (30 un.)?\n\n" +
      "A data de entrega fica a de hoje e não dá para desfazer pela tela.",
  );
  assert.match(deliverAllConfirm({ lots: 1, units: 1, already: 0 }, "2026-12-05", today), /^Atenção:/);
});

test("compra sem data não ganha aviso e não inventa data", () => {
  assert.match(deliverAllConfirm({ lots: 1, units: 2, already: 0 }, undefined, today), /^Marcar 1 item desta compra como entregue \(2 un\.\)\?/);
});

test("a nota depois de marcar diz o que foi marcado", () => {
  assert.equal(deliverAllDone({ marked: 4, already: 0, skipped: 0 }), "4 itens marcados como entregues.");
  assert.equal(deliverAllDone({ marked: 1, already: 1, skipped: 0 }), "1 item marcado como entregue. 1 já estava entregue.");
  assert.equal(
    deliverAllDone({ marked: 3, already: 2, skipped: 1 }),
    "3 itens marcados como entregues. 2 já estavam entregues. 1 sem unidade ficou de fora.",
  );
  assert.equal(deliverAllDone({ marked: 0, already: 4, skipped: 0 }), "Nada mudou: os 4 itens já estavam entregues.");
  assert.equal(deliverAllDone({ marked: 0, already: 1, skipped: 0 }), "Nada mudou: o item já estava entregue.");
  assert.equal(deliverAllDone({ marked: 0, already: 0, skipped: 2 }), "Nada mudou. 2 sem unidade ficaram de fora.");
});

test("o erro é um texto fixo, não a mensagem do servidor", () => {
  assert.equal(deliverAllError(new ApiError(404, "not found")), "Essa compra não existe mais. Atualize a página.");
  const other =
    "Não deu para marcar a compra inteira. Parte pode já ter sido marcada. Toque de novo: o que já foi marcado não muda de data.";
  assert.equal(deliverAllError(new ApiError(500, "write ledger: disk full")), other);
  assert.equal(deliverAllError(new TypeError("Failed to fetch")), other);
});
