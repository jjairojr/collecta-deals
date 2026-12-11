import assert from "node:assert/strict";
import { test } from "node:test";
import { afterWrite, emptyDraft, hasUnsaved, shown } from "../src/orderDraft.ts";

const order = { trackingCode: "", notes: "ligar antes" };
const save = (stored, sent) => ({ ...stored, ...sent });

test("digitar o rastreio, salvar a nota e marcar enviado: o rastreio digitado é o que vai", () => {
  const typed = { trackingCode: "AA123456789BR", notes: "cliente pediu caixa" };
  const noteSent = { notes: "cliente pediu caixa" };
  const afterNote = afterWrite(typed, noteSent);
  const stored = save(order, noteSent);
  assert.equal(shown(afterNote, stored, "trackingCode"), "AA123456789BR");
  assert.equal(shown(afterNote, stored, "notes"), "cliente pediu caixa");
  assert.ok(hasUnsaved(afterNote, stored), "o rastreio ainda está por salvar");

  const shipped = { status: "shipped", trackingCode: shown(afterNote, stored, "trackingCode") };
  assert.equal(shipped.trackingCode, "AA123456789BR");
  assert.ok(!hasUnsaved(afterWrite(afterNote, shipped), save(stored, shipped)));
});

test("digitar a nota e gravar o rastreio: a nota digitada continua no campo", () => {
  const typed = { trackingCode: "AA123456789BR", notes: "cliente pediu caixa" };
  const sent = { status: "shipped", trackingCode: "AA123456789BR" };
  const left = afterWrite(typed, sent);
  const stored = save(order, sent);
  assert.equal(shown(left, stored, "notes"), "cliente pediu caixa");
  assert.equal(left.trackingCode, null);
  assert.ok(hasUnsaved(left, stored));
});

test("mudar só a situação não mexe em nenhum dos dois campos", () => {
  const typed = { trackingCode: "AA1", notes: "x" };
  assert.deepEqual(afterWrite(typed, { status: "delivered" }), typed);
});

test("sem nada digitado, reler mostra o que está gravado", () => {
  assert.equal(shown(emptyDraft, order, "notes"), "ligar antes");
  assert.equal(shown(emptyDraft, { ...order, notes: "nota de outra pessoa", trackingCode: "BB1" }, "notes"), "nota de outra pessoa");
  assert.equal(shown(emptyDraft, { ...order, trackingCode: "BB1" }, "trackingCode"), "BB1");
  assert.ok(!hasUnsaved(emptyDraft, order));
});

test("campo apagado é mudança, e não volta sozinho para o valor gravado", () => {
  const cleared = { ...emptyDraft, notes: "" };
  assert.equal(shown(cleared, order, "notes"), "");
  assert.ok(hasUnsaved(cleared, order));
});

test("digitar o mesmo que já está gravado não conta como mudança", () => {
  assert.ok(!hasUnsaved({ ...emptyDraft, notes: " ligar antes " }, order));
});
