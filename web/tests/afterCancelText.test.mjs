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

test("aviso do topo: texto fechado, sem prometer botão e sem pedido novo pelo site", () => {
  assert.equal(
    AFTER_CANCEL_ALERT,
    "O pagamento chegou depois que o pedido foi cancelado. O pedido segue cancelado e o estoque não foi separado. O painel ainda não envia esse pedido. Não faça pedido novo pelo site: ele cobra o cliente de novo. Abra o pedido para decidir.",
  );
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

test("caixa no envio: os 3 parágrafos do Fechamento, com o pagamento nº N", () => {
  assert.deepEqual(afterCancelBox(paid, false, {}).paragraphs, [
    "Este pedido já estava cancelado quando o pagamento chegou. Ele segue cancelado, e o estoque não foi separado. O pagamento fica neste pedido: nunca cobre o cliente de novo.",
    "O painel ainda não envia pedido cancelado e não cria pedido sem cobrança. Não faça pedido novo pelo site para este cliente: o site cobra de novo.",
    "Para não enviar, devolva o pagamento nº 8 no Mercado Pago. Para enviar, deixe este aviso aberto até o painel ganhar a opção de enviar este pedido.",
  ]);
});

test("caixa na retirada: entrega e entregar no lugar de envia e enviar", () => {
  const [, second, third] = afterCancelBox(paid, true, {}).paragraphs;
  assert.equal(second, "O painel ainda não entrega pedido cancelado e não cria pedido sem cobrança. Não faça pedido novo pelo site para este cliente: o site cobra de novo.");
  assert.equal(
    third,
    "Para não entregar, devolva o pagamento nº 8 no Mercado Pago. Para entregar, deixe este aviso aberto até o painel ganhar a opção de entregar este pedido.",
  );
});

test("linha do #M: supersededBy, senão replacedBy; sem os dois, some", () => {
  assert.equal(afterCancelBox(paid, false, { supersededBy: 101 }).other, "O cliente tem o #101: abra antes de decidir.");
  assert.equal(afterCancelBox(paid, false, { supersededBy: 101, replacedBy: 102 }).other, "O cliente tem o #101: abra antes de decidir.");
  assert.equal(afterCancelBox(paid, false, { replacedBy: 102 }).other, "O cliente tem o #102: abra antes de decidir.");
  assert.equal(afterCancelBox(paid, false, {}).other, null);
});

test("nenhum texto promete pedido novo: \"pedido novo\" sempre vem depois de \"Não faça\"", () => {
  const texts = [AFTER_CANCEL_ALERT, ...[false, true].flatMap((pickup) => afterCancelBox(paid, pickup, { supersededBy: 101 }).paragraphs)];
  for (const t of texts) {
    for (const m of t.matchAll(/pedido novo/g)) {
      assert.ok(t.slice(0, m.index).endsWith("Não faça "), t);
    }
    assert.doesNotMatch(t, /estorn|WhatsApp/i, t);
  }
});
