import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const {
  AFTER_CANCEL_ALERT,
  afterCancelBox,
  afterCancelBoxTitle,
  afterCancelItem,
  afterCancelLine,
  afterCancelTitle,
  canRevive,
  REVIVED_LINE,
  revivedBox,
  reviveQuestion,
  reviveRefusal,
} = await vite.ssrLoadModule("/src/afterCancelText.ts");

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

test("aviso do topo (G920): passar para Pago ou devolver, sem pedido novo pelo site", () => {
  assert.equal(
    AFTER_CANCEL_ALERT,
    "O pagamento chegou depois que o pedido foi cancelado. O pedido segue cancelado e o estoque não foi separado. Não faça pedido novo pelo site: ele cobra o cliente de novo. Abra o pedido para decidir entre passar para Pago e devolver o pagamento.",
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

test("caixa no envio (G920): Pago pelo status, devolver o pagamento nº N, sem rastreio automático", () => {
  assert.deepEqual(afterCancelBox(paid, false, {}).paragraphs, [
    "Este pedido já estava cancelado quando o pagamento chegou. Ele segue cancelado, e o estoque não foi separado. O pagamento fica neste pedido: nunca cobre o cliente de novo.",
    "Para enviar, mude o status para Pago. O painel confere o valor e o estoque, separa os itens e diz o motivo se não der. Não faça pedido novo pelo site para este cliente: o site cobra de novo.",
    "Para não enviar, devolva o pagamento nº 8 no Mercado Pago. Passado para Pago, o cliente não recebe mensagem automática deste pedido, nem o rastreio.",
  ]);
});

test("caixa na retirada: entregar no lugar de enviar, sem falar de rastreio", () => {
  const [, second, third] = afterCancelBox(paid, true, {}).paragraphs;
  assert.equal(
    second,
    "Para entregar, mude o status para Pago. O painel confere o valor e o estoque, separa os itens e diz o motivo se não der. Não faça pedido novo pelo site para este cliente: o site cobra de novo.",
  );
  assert.equal(third, "Para não entregar, devolva o pagamento nº 8 no Mercado Pago. Passado para Pago, o cliente não recebe mensagem automática deste pedido.");
});

test("caixa do pedido do cofre: não oferece Pago", () => {
  for (const vault of [{ vault: { at: "x" } }, { vaultShip: { orders: [1] } }]) {
    const [, second] = afterCancelBox(paid, false, vault).paragraphs;
    assert.equal(second, "O painel não passa pedido do cofre para Pago. Não faça pedido novo pelo site para este cliente: o site cobra de novo.");
  }
});

test("linha do #M: supersededBy, senão replacedBy; sem os dois, some", () => {
  assert.equal(afterCancelBox(paid, false, { supersededBy: 101 }).other, "O cliente tem o #101: abra antes de decidir.");
  assert.equal(afterCancelBox(paid, false, { supersededBy: 101, replacedBy: 102 }).other, "O cliente tem o #101: abra antes de decidir.");
  assert.equal(afterCancelBox(paid, false, { replacedBy: 102 }).other, "O cliente tem o #102: abra antes de decidir.");
  assert.equal(afterCancelBox(paid, false, {}).other, null);
});

const refusals = [
  'o pedido não tem a nota "pago depois de cancelado"',
  "o pagamento nº 8 foi de R$ 511,99 e o pedido é de R$ 512,00: valores diferentes",
  "sem estoque livre: a unidade está reservada para outro pedido",
  "faltam 1 Box X: dê entrada no estoque antes de passar o pedido para Pago",
  "cancele o #101 antes",
  "cancele o #102 antes",
  "cancele o #103 antes",
  "não achei o #109, que trocou este pedido: confira antes",
  "pedido do cofre: o painel não passa para Pago",
  "o pagamento nº 8 já está marcado como resolvido",
];
const others = [
  { number: 101, status: "pending" },
  { number: 102, status: "paid" },
  { number: 103, status: "expired" },
];

test("nenhum texto promete pedido novo: \"pedido novo\" sempre vem depois de \"Não faça\"", () => {
  const texts = [
    AFTER_CANCEL_ALERT,
    REVIVED_LINE,
    revivedBox({ revived: { at: "2026-12-27T13:05:00Z", by: "painel (senha de admin)", paymentID: 8 } }, false),
    ...[false, true].flatMap((pickup) => [
      ...afterCancelBox(paid, pickup, { supersededBy: 101 }).paragraphs,
      ...afterCancelBox(paid, pickup, { vault: { at: "x" } }).paragraphs,
      reviveQuestion({ number: 104, supersededBy: 101 }, paid, pickup),
      ...refusals.map((r) => reviveRefusal(r, paid, pickup, others)),
    ]),
  ];
  for (const t of texts) {
    for (const m of t.matchAll(/pedido novo/g)) {
      assert.ok(t.slice(0, m.index).endsWith("Não faça "), t);
    }
    assert.doesNotMatch(t, /estorn|WhatsApp/i, t);
  }
});

test("opção Pago: só no cancelado com pagamento pago depois de cancelado, fora do cofre", () => {
  const cancelled = { status: "cancelled" };
  assert.equal(canRevive(cancelled, [paid]), true);
  assert.equal(canRevive(cancelled, [{ ...paid, afterCancel: false }]), false);
  assert.equal(canRevive(cancelled, []), false);
  assert.equal(canRevive({ status: "paid" }, [paid]), false);
  assert.equal(canRevive({ ...cancelled, vault: { at: "x" } }, [paid]), false);
  assert.equal(canRevive({ ...cancelled, vaultShip: { orders: [1] } }, [paid]), false);
});

test("pergunta antes de passar para Pago: pagamento, valor, cupom, sem mensagem e o #M", () => {
  assert.equal(
    reviveQuestion({ number: 104, supersededBy: 101 }, paid, false),
    `Passar o pedido #104 de Cancelado para Pago, com o pagamento nº 8 (${R("512,00")})?\n\nO painel separa os itens agora. O cliente não recebe mensagem automática deste pedido, nem o rastreio.\n\nAbra o #101 antes: se ele também estiver pago, o cliente pagou os dois.`,
  );
  assert.equal(
    reviveQuestion({ number: 104, replacedBy: 102 }, unknown, true),
    "Passar o pedido #104 de Cancelado para Pago, com o pagamento nº 8?\n\nO painel separa os itens agora. O cliente não recebe mensagem automática deste pedido.\n\nAbra o #102 antes: se ele também estiver pago, o cliente pagou os dois.",
  );
  assert.doesNotMatch(reviveQuestion({ number: 104 }, paid, false), /Abra o #/);
  assert.doesNotMatch(reviveQuestion({ number: 104, supersededBy: 101 }, paid, false), /cupom/i);
});

test("recusa do #M: pendente, pago e outro status", () => {
  assert.equal(
    reviveRefusal("cancele o #101 antes", paid, false, others),
    "O #101 ainda aguarda pagamento. Cancele o #101 antes de passar este para Pago: senão o cliente pode pagar os dois.",
  );
  assert.equal(
    reviveRefusal("cancele o #102 antes", paid, false, others),
    "O #102 também está pago: o cliente pagou os dois. Escolha qual dos dois pagamentos devolver. Para enviar este, devolva antes o pagamento do #102 no Mercado Pago. Para ficar com o #102, devolva o pagamento nº 8, deste pedido, no Mercado Pago.",
  );
  assert.equal(
    reviveRefusal("cancele o #102 antes", null, false, others),
    "O #102 também está pago: o cliente pagou os dois. Escolha qual dos dois pagamentos devolver. Para enviar este, devolva antes o pagamento do #102 no Mercado Pago. Para ficar com o #102, devolva o pagamento deste pedido no Mercado Pago.",
  );
  assert.match(reviveRefusal("cancele o #102 antes", paid, true, others), /Para entregar este/);
  assert.match(reviveRefusal("cancele o #102 antes", paid, false, [{ number: 102, status: "oversold" }]), /também está pago/);
  assert.equal(reviveRefusal("cancele o #103 antes", paid, false, others), "Cancele o #103 antes de passar este para Pago.");
  assert.equal(reviveRefusal("cancele o #105 antes", paid, false, others), "Cancele o #105 antes de passar este para Pago.");
});

const outM = (status, p, pickup) => reviveRefusal("cancele o #102 antes", p, pickup, [{ number: 102, status }]);

test("recusa do #M enviado: devolve só o deste pedido", () => {
  assert.equal(
    outM("shipped", paid, false),
    "O #102 já foi enviado ao cliente, e ele pagou os dois. Para não enviar duas vezes, devolva o pagamento nº 8, deste pedido, no Mercado Pago.",
  );
  assert.equal(
    outM("shipped", null, true),
    "O #102 já foi enviado ao cliente, e ele pagou os dois. Para não entregar duas vezes, devolva o pagamento deste pedido no Mercado Pago.",
  );
});

test("recusa do #M entregue: devolve só o deste pedido", () => {
  assert.equal(
    outM("delivered", paid, false),
    "O #102 já foi entregue ao cliente, e ele pagou os dois. Para não enviar duas vezes, devolva o pagamento nº 8, deste pedido, no Mercado Pago.",
  );
  assert.equal(
    outM("delivered", paid, true),
    "O #102 já foi entregue ao cliente, e ele pagou os dois. Para não entregar duas vezes, devolva o pagamento nº 8, deste pedido, no Mercado Pago.",
  );
});

test("recusa do #M no cofre: devolve só o deste pedido", () => {
  assert.equal(
    outM("vault", paid, false),
    "O #102 já está no cofre do cliente, e ele pagou os dois. Para não cobrar a mesma compra duas vezes, devolva o pagamento nº 8, deste pedido, no Mercado Pago.",
  );
  assert.equal(
    outM("vault", null, true),
    "O #102 já está no cofre do cliente, e ele pagou os dois. Para não cobrar a mesma compra duas vezes, devolva o pagamento deste pedido no Mercado Pago.",
  );
  for (const status of ["shipped", "delivered", "vault"]) {
    for (const p of [paid, null]) {
      for (const pickup of [false, true]) {
        const t = outM(status, p, pickup);
        assert.doesNotMatch(t, /#102 no Mercado Pago|também está pago|Escolha/, `${status} ${pickup}`);
      }
    }
  }
});

test("recusa de valor e de estoque: diz o que fazer e que nada foi separado", () => {
  assert.equal(
    reviveRefusal("o pagamento nº 8 foi de R$ 511,99 e o pedido é de R$ 512,00: valores diferentes", paid, false, others),
    "O pagamento nº 8 foi de R$ 511,99 e o pedido é de R$ 512,00: valores diferentes. O painel só passa para Pago com o valor igual ao do pedido. Para não enviar, devolva o pagamento nº 8 no Mercado Pago.",
  );
  assert.equal(
    reviveRefusal("sem estoque livre: a unidade está reservada para outro pedido", paid, true, others),
    "Sem estoque livre: a unidade está reservada para outro pedido. Nada foi separado. Para não entregar, devolva o pagamento nº 8 no Mercado Pago.",
  );
  assert.equal(
    reviveRefusal("faltam 1 Box X: dê entrada no estoque antes de passar o pedido para Pago", paid, false, others),
    "Faltam 1 Box X: dê entrada no estoque antes de passar o pedido para Pago. Nada foi separado. Para não enviar, devolva o pagamento nº 8 no Mercado Pago.",
  );
});

test("recusa sem texto próprio: maiúscula e ponto; #M que sumiu manda atualizar", () => {
  assert.equal(reviveRefusal('o pedido não tem a nota "pago depois de cancelado"', paid, false, others), 'O pedido não tem a nota "pago depois de cancelado".');
  assert.equal(reviveRefusal("pedido do cofre: o painel não passa para Pago", paid, false, others), "Pedido do cofre: o painel não passa para Pago.");
  assert.equal(
    reviveRefusal("não achei o #109, que trocou este pedido: confira antes", paid, false, others),
    "O #109, do mesmo cliente, não apareceu. Atualize a página e abra o #109 antes de passar este para Pago.",
  );
});

test("pedido passado para Pago no painel: linha e caixa, com hora de Brasília", () => {
  assert.equal(REVIVED_LINE, "Pago no painel após cancelar");
  const revived = { revived: { at: "2026-12-27T13:05:00Z", by: "painel (senha de admin)", paymentID: 8 } };
  assert.equal(
    revivedBox(revived, false),
    "Passado de cancelado para Pago no painel em 27/12 10:05, com o pagamento nº 8. O cliente não recebe mensagem automática deste pedido, nem o rastreio.",
  );
  assert.equal(
    revivedBox(revived, true),
    "Passado de cancelado para Pago no painel em 27/12 10:05, com o pagamento nº 8. O cliente não recebe mensagem automática deste pedido.",
  );
  assert.equal(revivedBox({}, false), null);
});
