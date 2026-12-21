import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { AFTER_CANCEL_ALERT, afterCancelBox, afterCancelBoxTitle, afterCancelItem, afterCancelLine, afterCancelTitle } =
  await vite.ssrLoadModule("/src/afterCancelText.ts");

// brl2 usa o espaço do pt-BR (U+00A0) entre R$ e o número.
const R = (v) => `R$\u00a0${v}`;
const paid = { number: 104, paymentID: 8, amount: 512, afterCancel: true };
const unknown = { ...paid, amount: null };

test("título do aviso no singular e no plural", () => {
  assert.equal(afterCancelTitle(1), "1 pedido pago depois de cancelado");
  assert.equal(afterCancelTitle(3), "3 pedidos pagos depois de cancelados");
});

test("item do aviso, com e sem valor", () => {
  assert.equal(afterCancelItem(paid), `Pedido #104: cancelado, depois pagou ${R("512,00")}, pagamento 8`);
  assert.equal(afterCancelItem(unknown), "Pedido #104: cancelado, depois pagou (valor não registrado), pagamento 8");
});

test("parágrafo do aviso diz devolver, não estornar, e não manda falar com o cliente", () => {
  assert.match(AFTER_CANCEL_ALERT, /devolver o pagamento no Mercado Pago/);
  assert.match(AFTER_CANCEL_ALERT, /“Já resolvi”/);
  assert.doesNotMatch(AFTER_CANCEL_ALERT, /estorn|WhatsApp/i);
});

test("linha da tabela, com e sem valor, cabe onde o \"valor diferente\" já cabe", () => {
  assert.equal(afterCancelLine(paid), `Pagou ${R("512,00")} após cancelar`);
  assert.equal(afterCancelLine(unknown), "Pago após cancelar");
  assert.ok(afterCancelLine(paid).length <= `Pagou ${R("512,00")}, valor diferente`.length);
});

test("caixa do pedido aberto: título com e sem valor", () => {
  assert.equal(afterCancelBoxTitle(paid), `Pago depois de cancelado: ${R("512,00")}, nº 8`);
  assert.equal(afterCancelBoxTitle(unknown), "Pago depois de cancelado: valor não registrado, nº 8");
});

test("caixa: enviar no envio, entregar na retirada, devolver o pagamento certo", () => {
  const ship = afterCancelBox(paid, false, {});
  assert.equal(
    ship,
    "Este pedido já estava cancelado quando o pagamento chegou. Ele segue cancelado, e o estoque não foi separado. A loja decide: enviar (confira o estoque antes) ou devolver o 8 no Mercado Pago.",
  );
  assert.match(afterCancelBox(paid, true, {}), /A loja decide: entregar \(confira/);
  assert.doesNotMatch(ship, /Não devolva|estorn/);
});

test("caixa: com o pedido novo (#412) ou o pago que cancelou este, manda abrir o outro antes", () => {
  const line = " O cliente tem o #120: abra antes de decidir.";
  assert.ok(afterCancelBox(paid, false, { supersededBy: 120 }).endsWith(line));
  assert.ok(afterCancelBox(paid, false, { replacedBy: 120 }).endsWith(line));
  assert.doesNotMatch(afterCancelBox(paid, false, {}), /O cliente tem/);
});
