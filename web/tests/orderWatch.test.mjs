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
