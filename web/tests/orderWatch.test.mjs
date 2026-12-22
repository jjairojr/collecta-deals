import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

// Lote 131: avisos da tela Pedidos para o balcão. Textos do design.md, "Pedidos no balcão".
const vite = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
after(() => vite.close());
const watch = await vite.ssrLoadModule("/src/orderWatch.ts");

const order = (over = {}) => ({
  status: "pending",
  paymentMethod: "card",
  mp: {},
  notes: "",
  expiresAt: "0001-01-01T00:00:00Z",
  ...over,
});

test("B3: cartão em análise aparece como em confirmação", () => {
  assert.equal(watch.cardConfirming(order({ mp: { status: "in_process" } })), true);
  assert.equal(watch.cardConfirming(order({ mp: { siteCardOpen: { key: "k", at: "2026-12-11T20:00:00Z" } } })), true);
  assert.equal(watch.CARD_LINE, "Cartão em confirmação");
  assert.ok(watch.CARD_BOX.includes("Não cancele."));
  assert.ok(watch.CARD_CANCEL.startsWith("O cartão ainda está em confirmação."));
});

test("B3: Pix pendente, cartão sem envio aberto e cartão já pago não avisam", () => {
  assert.equal(watch.cardConfirming(order({ paymentMethod: "pix", mp: { status: "in_process" } })), false);
  assert.equal(watch.cardConfirming(order({ mp: {} })), false);
  assert.equal(watch.cardConfirming(order({ mp: { status: "rejected" } })), false);
  assert.equal(watch.cardConfirming(order({ status: "paid", mp: { status: "in_process" } })), false);
  assert.equal(watch.cardConfirming(order({ status: "cancelled", mp: { status: "in_process" } })), false);
});

// 11/12 20:00 em Brasília (23:00 UTC); o pedido vale até 20:43.
const NOW = Date.parse("2026-12-11T23:00:00Z");
const MAY = "cancelado: o pedido #7, anterior, do mesmo comprador foi pago; Pix 5101 não cancelado no Mercado Pago (falhou): o QR pode ainda valer até o prazo do pedido";
const cancelled = (over = {}) =>
  order({ status: "cancelled", paymentMethod: "pix", replacedBy: 7, notes: MAY, expiresAt: "2026-12-11T23:43:00Z", ...over });

test("B1: cancelado com QR que ainda pode ser pago mostra até que horas e a caixa âmbar", () => {
  const r = watch.replacedOf(cancelled(), NOW);
  assert.equal(r.qr, true);
  assert.equal(r.line, "QR do Pix vale até 20:43");
  assert.equal(
    r.box,
    "Cancelado porque o #7, do mesmo cliente, foi pago. O QR do Pix deste pedido ainda pode ser pago até 20:43. Não entregue nem envie nada por ele. Se ele virar Pago, o cliente pagou duas vezes.",
  );
});

test("B1: em outro dia, a hora leva a data", () => {
  const r = watch.replacedOf(cancelled({ expiresAt: "2026-12-12T12:10:00Z" }), NOW);
  assert.equal(r.line, "QR do Pix vale até 12/12, 09:10");
});

test("B1: as três notas do servidor que dizem que o QR pode valer contam", () => {
  for (const note of [
    "Pix não conferido no Mercado Pago (timeout): um QR pode ainda valer até o prazo do pedido",
    "pagamento 5101 não conferido no Mercado Pago: se for Pix, o QR pode ainda valer até o prazo do pedido",
    "Pix 5101 não cancelado no Mercado Pago (erro): o QR pode ainda valer até o prazo do pedido",
  ]) {
    assert.equal(watch.replacedOf(cancelled({ notes: note }), NOW).qr, true, note);
  }
});

test("B1: depois do horário, ou com o Pix cancelado, só a linha cinza", () => {
  const done = "Cancelado porque o #7, do mesmo cliente, foi pago. Nada a fazer.";
  assert.deepEqual(watch.replacedOf(cancelled({ expiresAt: "2026-12-11T22:59:00Z" }), NOW), { qr: false, box: done });
  assert.deepEqual(
    watch.replacedOf(cancelled({ notes: "cancelado: o pedido #7, anterior, do mesmo comprador foi pago; Pix 5101 cancelado no Mercado Pago" }), NOW),
    { qr: false, box: done },
  );
  assert.deepEqual(watch.replacedOf(cancelled({ notes: "" }), NOW), { qr: false, box: done });
});

test("B1: cancelado sem replacedBy, ou outro status, não ganha aviso", () => {
  assert.equal(watch.replacedOf(cancelled({ replacedBy: undefined }), NOW), null);
  assert.equal(watch.replacedOf(cancelled({ status: "pending" }), NOW), null);
  assert.equal(watch.replacedOf(cancelled({ status: "paid" }), NOW), null);
});

test("B1: a nota longa abre com 4 linhas", () => {
  assert.equal(watch.notesRows(MAY), 4);
  assert.equal(watch.notesRows("curta"), 1);
});

const paidTwice = (over = {}) => order({ status: "paid", paymentMethod: "pix", replacedBy: 9, mp: { paymentID: 1097, status: "approved" }, ...over });

test("B2: pago depois de cancelado manda devolver o pagamento certo", () => {
  assert.equal(watch.PAID_AFTER_CANCEL_LINE, "Pago depois de cancelado");
  assert.equal(
    watch.paidAfterCancel(paidTwice(), true),
    "O cliente pagou duas vezes: este pedido foi cancelado porque o #9 foi pago, e depois ele pagou o Pix deste. Pergunte no WhatsApp se quer os dois. Se não, entregue só o #9 e devolva o pagamento 1097 no Mercado Pago.",
  );
  assert.ok(watch.paidAfterCancel(paidTwice(), false).includes("Se não, envie só o #9 e devolva o pagamento 1097"));
});

test("B2: some quando o status sai de Pago, e não vale sem replacedBy", () => {
  for (const status of ["shipped", "delivered", "refunded", "cancelled", "pending"]) {
    assert.equal(watch.paidAfterCancel(paidTwice({ status }), false), null, status);
  }
  assert.equal(watch.paidAfterCancel(paidTwice({ replacedBy: undefined }), false), null);
});

// Lote 172 (G497): pedido trocado por um pedido novo do mesmo cliente. Textos do
// design.md, "Lote 172 (G497)", parte 4. Nunca "foi pago": o novo pode estar pendente.
const superseded = (over = {}) =>
  order({ status: "cancelled", paymentMethod: "pix", supersededBy: 12, notes: "", expiresAt: "2026-12-11T23:43:00Z", ...over });

test("G497: trocado com o QR já sem valor mostra a linha cinza e a caixa cinza", () => {
  assert.deepEqual(watch.replacedOf(superseded(), NOW), {
    qr: false,
    box: "Trocado pelo #12, nova tentativa do mesmo cliente. Nada a fazer.",
    line: "Trocado pelo #12",
  });
  assert.deepEqual(watch.replacedOf(superseded({ expiresAt: "2026-12-11T22:59:00Z", notes: MAY }), NOW).line, "Trocado pelo #12");
});

test("G497: trocado com o QR do Pix que ainda pode ser pago fica âmbar", () => {
  const note = "Pix 5101 não cancelado no Mercado Pago (erro): o QR pode ainda valer até o prazo do pedido";
  const r = watch.replacedOf(superseded({ notes: note }), NOW);
  assert.equal(r.qr, true);
  assert.equal(r.line, "QR do Pix vale até 20:43");
  assert.equal(
    r.box,
    "Trocado pelo #12, nova tentativa do mesmo cliente. O QR do Pix deste pedido ainda pode ser pago até 20:43. Não entregue nem envie nada por ele. Se ele virar Pago, o cliente pagou duas vezes.",
  );
});

test("G497: o texto nunca diz que o novo foi pago; cancelado antigo sem o campo segue sem aviso", () => {
  for (const notes of ["", "Pix 5101 não cancelado no Mercado Pago (erro): o QR pode ainda valer até o prazo do pedido"]) {
    const r = watch.replacedOf(superseded({ notes }), NOW);
    assert.ok(!r.box.includes("foi pago") && !r.line.includes("foi pago"), r.box);
  }
  assert.equal(watch.replacedOf(superseded({ supersededBy: undefined }), NOW), null);
  assert.equal(watch.replacedOf(superseded({ supersededBy: 0 }), NOW), null);
  assert.equal(watch.replacedOf(superseded({ status: "pending" }), NOW), null);
});

test("G497: com replacedBy, o texto de pago continua igual e sem a linha nova", () => {
  const r = watch.replacedOf(cancelled({ notes: "", supersededBy: 12 }), NOW);
  assert.deepEqual(r, { qr: false, box: "Cancelado porque o #7, do mesmo cliente, foi pago. Nada a fazer." });
});

// Lote 172 (G497): o #A trocado pelo #N e pago depois (página do Mercado Pago ainda aberta).
// A lista mostra "Trocado pelo #N" e "Pago depois de cancelado" juntas, sem dizer que o #N foi pago.
const supersededPaid = (over = {}) =>
  order({ status: "paid", paymentMethod: "card", supersededBy: 12, mp: { paymentID: 1201, status: "approved" }, ...over });

test("G497: trocado e pago depois mostra as duas linhas e a caixa", () => {
  assert.equal(watch.supersededPaidLine(supersededPaid()), "Trocado pelo #12");
  assert.equal(
    watch.paidAfterCancel(supersededPaid(), false),
    "O cliente pagou este pedido depois de fazer o #12. Abra o #12 antes de enviar. Se o #12 também estiver Pago, o cliente pagou duas vezes: pergunte no WhatsApp se quer os dois; se não, envie só um e devolva o outro pagamento no Mercado Pago. Se o #12 estiver Aguardando pagamento, espere ele virar Expirado e então envie este.",
  );
  assert.equal(
    watch.paidAfterCancel(supersededPaid(), true),
    "O cliente pagou este pedido depois de fazer o #12. Abra o #12 antes de entregar. Se o #12 também estiver Pago, o cliente pagou duas vezes: pergunte no WhatsApp se quer os dois; se não, entregue só um e devolva o outro pagamento no Mercado Pago. Se o #12 estiver Aguardando pagamento, espere ele virar Expirado e então entregue este.",
  );
  assert.ok(!watch.paidAfterCancel(supersededPaid(), false).includes("foi pago"));
  assert.equal(watch.replacedOf(supersededPaid(), NOW), null);
});

test("G497: trocado e pago depois some fora de Pago; com replacedBy fica o texto de antes", () => {
  for (const status of ["shipped", "delivered", "refunded", "oversold", "pending", "cancelled"]) {
    assert.equal(watch.paidAfterCancel(supersededPaid({ status }), false), null, status);
    assert.equal(watch.supersededPaidLine(supersededPaid({ status })), null, status);
  }
  assert.equal(watch.supersededPaidLine(supersededPaid({ supersededBy: undefined })), null);
  assert.equal(watch.supersededPaidLine(paidTwice({ supersededBy: 12 })), null);
  assert.ok(watch.paidAfterCancel(paidTwice({ supersededBy: 12 }), false).startsWith("O cliente pagou duas vezes: este pedido foi cancelado porque o #9 foi pago"));
});

test("G920: o passado para Pago no painel não repete o aviso de pago duas vezes nem o \"Trocado pelo\"", () => {
  const revived = { at: "2026-12-27T13:05:00Z", by: "painel (senha de admin)", paymentID: 8 };
  const superseded = order({ status: "paid", supersededBy: 101, mp: { paymentID: 8, status: "approved" } });
  const replaced = order({ status: "paid", replacedBy: 102, mp: { paymentID: 8, status: "approved" } });
  assert.notEqual(watch.paidAfterCancel(superseded, false), null);
  assert.notEqual(watch.paidAfterCancel(replaced, false), null);
  assert.equal(watch.supersededPaidLine(superseded), "Trocado pelo #101");
  assert.equal(watch.paidAfterCancel({ ...superseded, revived }, false), null);
  assert.equal(watch.paidAfterCancel({ ...replaced, revived }, false), null);
  assert.equal(watch.supersededPaidLine({ ...superseded, revived }), null);
});
