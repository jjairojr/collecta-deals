import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const r = await vite.ssrLoadModule("/src/orderReturn.ts");
const { riderLabel } = await vite.ssrLoadModule("/src/orderShipping.ts");
const { errorMessage } = await vite.ssrLoadModule("/src/errors.ts");

const back = (units, more = {}) => ({ id: `r${units}`, at: "2026-12-28T15:00:00Z", units, live: true, shipped: true, ...more });
const line = (name, qty, unitBRL, more = {}) => {
  const all = qty * (more.units ?? 1);
  const gone = (more.returns ?? []).reduce((n, x) => n + x.units, 0);
  return { sku: name, name, qty, unitBRL, tradeIDs: ["t"], unitsOut: all - gone, paidBRL: qty * unitBRL, ...more };
};
// 2 boxes, 1 carta e 3 toploaders.
const order = (status, more = {}) => ({
  id: "o",
  number: 1048,
  status,
  shipping: { serviceID: 1 },
  totals: { discountBRL: 37.3 },
  mp: { paymentID: 77, status: "approved" },
  lines: [line("Box", 2, 249.9), line("Venusaur", 1, 89.9), line("Toploader", 3, 39.9)],
  ...more,
});
const took = (status, shipped) => order(status, { lines: [line("Box", 2, 249.9), line("Venusaur", 1, 89.9), line("Toploader", 3, 39.9, { returns: [back(1, { shipped })] })] });

test("o botão segue a situação do pedido", () => {
  assert.equal(r.returnButton(order("paid")).label, "Tirar item do pedido");
  for (const status of ["shipped", "delivered"]) {
    assert.equal(r.returnButton(order(status)).label, "Devolver item ao estoque");
  }
  const closed = r.returnButton(order("refunded"));
  assert.deepEqual([closed.label, closed.whole], ["Devolver ao estoque", false]);
  assert.equal(closed.help, "6 unidades deste pedido ainda contam como vendidas. Use quando o produto voltar para a loja.");
  for (const status of ["pending", "failed", "expired", "oversold"]) {
    assert.equal(r.returnButton(order(status)), null);
  }
  assert.equal(r.returnButton(order("refunded", { lines: [line("Box", 1, 10, { tradeIDs: [] })] })), null);
});

test("uma unidade só: sem botão no pedido que vale, pergunta simples no reembolsado", () => {
  const one = { lines: [line("Box", 1, 10)] };
  for (const status of ["paid", "shipped", "delivered"]) {
    assert.equal(r.returnButton(order(status, one)), null);
    assert.equal(r.returnButton(order(status, { lines: [line("Box", 2, 10, { returns: [back(1)] })] })), null);
  }
  assert.equal(r.returnButton(order("refunded", one)).whole, true);
  assert.equal(r.wholeQuestion(order("refunded", one)), "Devolver ao estoque 1× Box, do pedido #1048?");
  // Sem o estoque lido, o pedido que vale não oferece escolha, e o reembolsado devolve tudo como antes.
  const blind = { lines: [line("Box", 3, 10, { unitsOut: undefined })] };
  assert.equal(r.returnButton(order("paid", blind)), null);
  const whole = r.returnButton(order("refunded", blind));
  assert.deepEqual([whole.whole, whole.help], [true, "Os itens deste pedido ainda contam como vendidos. Use quando o produto voltar para a loja."]);
  assert.equal(r.wholeQuestion(order("refunded", blind)), "Devolver ao estoque os itens do pedido #1048?");
});

test("tudo marcado: o pedido que vale manda mudar o status, e o encerrado devolve tudo", () => {
  assert.equal(r.wholeOrder(order("paid"), 5), null);
  assert.equal(r.wholeOrder(order("paid"), 6), "Isso é o pedido inteiro. Mude o status para Reembolsado.");
  assert.equal(
    r.wholeOrder(order("delivered"), 6),
    "Isso é o pedido inteiro. Mude o status para Reembolsado e depois toque em Devolver ao estoque.",
  );
  assert.equal(r.wholeOrder(order("refunded"), 6), null);
  assert.deepEqual(
    [["paid", 0], ["paid", 1], ["delivered", 2], ["refunded", 5], ["refunded", 6]].map(([s, n]) => r.sendLabel(order(s), n)),
    ["Tirar", "Tirar 1 unidade", "Devolver 2 unidades", "Devolver 5 unidades", "Devolver tudo"],
  );
  assert.equal(r.choicesOf(order("refunded"), [2, 1, 3]), null);
  assert.deepEqual(r.choicesOf(order("refunded"), [2, 0, 3]), [{ line: 0, units: 2, out: 2 }, { line: 2, units: 3, out: 3 }]);
  assert.deepEqual(r.choicesOf(took("delivered"), [0, 0, 1]), [{ line: 2, units: 1, out: 2 }]);
});

test("a lista separa o que segue do que saiu, e a soma é o valor da linha", () => {
  const rows = r.rowsOf(line("Toploader", 3, 39.9, { returns: [back(1), back(1, { id: "b" })] }));
  assert.deepEqual(rows.box, { text: "1×", note: null, totalBRL: 39.9 });
  assert.deepEqual(rows.gone.map((g) => [g.text, g.totalBRL]), [["1×", 39.9], ["1×", 39.9]]);
  assert.equal(r.rowsOf(line("Box", 2, 10, { returns: [back(2)] })).box, null);
  for (let units = 2; units <= 7; units++) {
    for (const price of [79.9, 75.91, 10.01, 33.33]) {
      const l = line("Kit", 1, price, { units, returns: Array.from({ length: units - 1 }, (_, i) => back(1, { id: `${i}` })) });
      const { box, gone } = r.rowsOf(l);
      const sum = Math.round(box.totalBRL * 100) + gone.reduce((n, g) => n + Math.round(g.totalBRL * 100), 0);
      assert.equal(sum, Math.round(price * 100), `kit de ${units} a ${price}`);
    }
  }
});

test("unidades e produtos no título, sem devolução", () => {
  assert.equal(r.itemsTitle(order("paid", { lines: [{ qty: 1 }] })), "Itens · 1 unidade, 1 produto");
  assert.equal(r.itemsTitle(order("paid", { lines: [{ qty: 4 }, { qty: 11 }] })), "Itens · 15 unidades, 2 produtos");
});

test("kit inteiro continua como hoje; só o quebrado conta em unidades soltas", () => {
  const kit = line("Kit", 2, 80, { units: 4 });
  assert.deepEqual(r.rowsOf(kit), { box: { text: "2×", note: null, totalBRL: 160 }, unitBRL: 80, gone: [] });
  assert.equal(r.itemsTitle(order("paid", { lines: [kit] })), "Itens · 2 unidades, 1 produto");
  const broken = { ...line("Kit", 1, 79.9, { units: 4, returns: [back(1, { shipped: false })] }) };
  assert.deepEqual(r.rowsOf(broken).box, { text: "3 un.", note: "3 de 4 unidades do kit", totalBRL: 59.92 });
  assert.equal(r.rowsOf(broken).gone[0].text, "1 un.");
  assert.equal(r.itemsTitle(order("paid", { lines: [line("Venusaur", 1, 89.9), broken] })), "Enviar · 4 unidades, 2 produtos");
  // Tirado um kit inteiro de dois, o que sobra é um kit.
  assert.equal(r.rowsOf({ ...kit, returns: [back(4)] }).box.text, "1×");
});

test("antes do envio, a tela diz o que não vai na caixa; depois, o pedido como foi comprado", () => {
  const paid = took("paid", false);
  assert.equal(r.itemsTitle(paid), "Enviar · 5 unidades, 3 produtos");
  assert.deepEqual(r.rowNote(paid), { text: "1 unidade saiu do pedido: não enviar", alert: true });
  assert.deepEqual(r.goneText(paid, paid.lines[2].returns[0]), { text: "Saiu do pedido em 28/12: não enviar", alert: true });
  const sent = took("shipped", false);
  assert.equal(r.itemsTitle(sent), "Itens · 6 unidades, 3 produtos");
  assert.deepEqual(r.rowNote(sent), { text: "1 de 6 unidades voltou", alert: false });
  assert.equal(r.goneText(sent, sent.lines[2].returns[0]).text, "Saiu do pedido em 28/12, antes do envio");
  const delivered = took("delivered", true);
  assert.equal(r.goneText(delivered, delivered.lines[2].returns[0]).text, "Voltou ao estoque em 28/12");
  assert.equal(r.rowNote(order("paid")), null);
  assert.equal(r.rowNote(took("refunded", true)), null);
  // Em retirada, ninguém envia.
  const pickup = { ...paid, shipping: { serviceID: -1 } };
  assert.equal(r.itemsTitle(pickup), "Entregar · 5 unidades, 3 produtos");
  assert.equal(r.rowNote(pickup).text, "1 unidade saiu do pedido: não entregar");
});

test("quem vai junto conta só o que vai na caixa", () => {
  assert.equal(riderLabel(took("paid", false)), "#1048 (5 itens)");
  assert.equal(riderLabel(order("paid")), "#1048 (6 itens)");
});

test("Desfazer some quando o que saiu antes do envio já não foi na caixa", () => {
  assert.equal(r.canUndo({ status: "paid" }, back(1, { shipped: false })), true);
  assert.equal(r.canUndo({ status: "shipped" }, back(1, { shipped: false })), false);
  assert.equal(r.canUndo({ status: "delivered" }, back(1)), true);
  assert.equal(r.canUndo({ status: "refunded" }, back(1)), false);
  assert.equal(r.canUndo({ status: "paid" }, back(1, { live: false })), false);
  const box = line("Box", 2, 10);
  assert.deepEqual(r.undoQuestion(order("paid"), box, 1), {
    title: "Pôr o item de volta no pedido?",
    text: "1× Box sai do estoque e volta para o pedido #1048.",
    confirm: "Pôr de volta",
  });
  assert.equal(r.undoQuestion(order("delivered"), box, 2).text, "2× Box saem do estoque e voltam a contar como vendidas no pedido #1048.");
  assert.equal(r.undoDone(box, 1), "Desfeito: 1 unidade de Box voltou para o pedido.");
});

test("cada linha da janela diz o que foi pago, o máximo e por que não tem contador", () => {
  const money = (v) => `R$ ${v.toFixed(2).replace(".", ",")}`;
  const row = (status, l) => r.returnRow({ status }, l, money);
  assert.deepEqual(row("delivered", line("Box", 2, 249.9, { paidBRL: 474.81 })), { max: 2, note: null, paid: "Pago: R$ 474,81 por 2", kit: null });
  assert.equal(row("delivered", line("Venusaur", 1, 89.9)).paid, "Pago: R$ 89,90");
  const kit = row("delivered", line("Kit", 1, 75.9, { units: 4, returns: [back(1)] }));
  assert.deepEqual(kit, { max: 3, note: "1 de 4 já voltou", paid: "Pago: R$ 75,90 pelo kit", kit: "Kit de 4: conte as unidades soltas" });
  assert.equal(row("paid", line("Kit", 2, 75.9, { units: 4 })).paid, "Pago: R$ 151,80 pelos 2 kits");
  assert.equal(row("paid", line("Box", 4, 10, { returns: [back(2)] })).note, "2 de 4 já saíram");
  assert.deepEqual([row("paid", line("Box", 1, 10, { returns: [back(1)] })).note, row("shipped", line("Box", 1, 10, { returns: [back(1)] })).note], ["Já saiu", "Já voltou"]);
  assert.equal(row("delivered", line("Antigo", 1, 10, { tradeIDs: [], unitsOut: 0 })).note, "Sem baixa neste pedido. Acerte a quantidade no Estoque.");
});

test("a janela de cada situação", () => {
  assert.equal(r.returnWindow(order("paid")).title, "Tirar item do pedido #1048");
  assert.equal(r.returnWindow(order("paid")).trade, null);
  assert.match(r.returnWindow(order("shipped")).trade, /^Trocou por um igual\?/);
  assert.equal(r.returnWindow(order("refunded")).startsFull, true);
  assert.equal(r.returnWindow(order("paid")).values, "Valor pago, já com o cupom e sem o frete. Só para consulta.");
  assert.equal(r.returnWindow(order("paid", { totals: {} })).values, "Valor pago sem o frete. Só para consulta.");
});

test("o aviso verde diz o que falta, e lembra de avisar o cliente só antes do envio", () => {
  assert.deepEqual(r.returnDone(took("paid", false), 1, "Pago"), {
    text: "1 unidade saiu do pedido e voltou ao estoque. Falta enviar 5 unidades.",
    remind: "Avise o cliente: a página dele continua com o pedido inteiro.",
  });
  assert.deepEqual(r.returnDone(took("delivered", true), 1, "Entregue"), {
    text: "1 unidade voltou ao estoque. O pedido continua Entregue.",
    remind: null,
  });
  const some = order("refunded", { lines: [line("Box", 6, 10, { unitsOut: 4 })] });
  assert.equal(r.returnDone(some, 2, "").text, "2 unidades voltaram ao estoque. 4 unidades ainda contam como vendidas.");
  const none = order("refunded", { lines: [line("Box", 6, 10, { unitsOut: 0 })] });
  assert.equal(r.returnDone(none, 6, "").text, "Tudo voltou ao estoque.");
});

test("a pergunta do Reembolsado aponta o caminho de tirar um item só", () => {
  assert.equal(
    r.closingText(order("paid")),
    "Todos os itens voltam para o estoque, e não só um. Para tirar só um item, feche esta pergunta e use Tirar item do pedido.",
  );
  assert.equal(r.closingText(took("paid", false)), "O que ainda está no pedido (5 unidades) volta para o estoque.");
  assert.equal(r.closingText(order("paid", { lines: [line("Box", 1, 10)] })), "Os itens vendidos voltam para o estoque.");
  // "Sem estoque" não tem o botão de tirar item.
  assert.equal(r.closingText(order("oversold")), "Todos os itens já baixados voltam para o estoque, e não só um.");
  assert.equal(r.partialMoney(took("refunded", true)), null);
  const unseen = "1 unidade voltou ao estoque. O painel não viu devolução de parte do dinheiro: confira este pagamento no Mercado Pago.";
  assert.equal(r.partialMoney(took("delivered", true)), unseen);
});

test("com o aviso de devolução de parte, a linha das unidades não fala do dinheiro", () => {
  const part = { paymentID: 77, status: "approved", statusDetail: "partially_refunded" };
  const unseen = /O painel não viu devolução de parte/;
  const line = (mp) => r.partialMoney({ ...took("delivered", true), mp: { paymentID: 77, status: "approved", ...mp } });
  for (const status of ["approved", "charged_back"]) {
    assert.equal(line({ status, statusDetail: "partially_refunded" }), "1 unidade voltou ao estoque.");
    assert.equal(line({ status, attempts: [part] }), "1 unidade voltou ao estoque.");
    assert.match(line({ status }), unseen);
  }
  // O aviso de outro pagamento não é o deste.
  assert.match(line({ attempts: [{ ...part, paymentID: 78 }] }), unseen);
});

test("a devolução que parou no meio chega inteira à tela, sem detalhe de programa", () => {
  const text = (why) => `Só parte voltou: 1× Teach voltou; Mew não. Motivo: ${why}. Confira o pedido e devolva o que faltou.`;
  assert.equal(errorMessage(409, text("open /data/trades.json: permission denied"), true), text("o servidor não conseguiu gravar"));
  assert.equal(errorMessage(409, text("trade not found"), true), text("Esse item não existe mais. Atualize a página"));
  assert.equal(errorMessage(409, "Esse pedido mudou: 1 de 3 já voltou. Atualize a página.", true), "Esse pedido mudou: 1 de 3 já voltou. Atualize a página.");
});

test("avisa quando o que volta é mais barato que o produto no site", () => {
  const money = (v) => `R$ ${v.toFixed(2).replace(".", ",")}`;
  const l = line("Box", 4, 10, { siteBRL: 130, resale: [{ units: 1, askBRL: 0 }, { units: 1, askBRL: 140 }, { units: 1, askBRL: 85 }, { units: 1, askBRL: 80 }] });
  assert.deepEqual([0, 1, 2].map((n) => r.resaleNote(l, n, money)), [null, null, null]);
  assert.equal(r.resaleNote(l, 3, money), "Volta à venda por R$ 85,00. Este produto está hoje por R$ 130,00.");
  assert.equal(r.resaleNote(l, 4, money), "Volta à venda por R$ 80,00. Este produto está hoje por R$ 130,00.");
  assert.equal(r.resaleNote(line("Box", 2, 10), 2, money), null);
});
