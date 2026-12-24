import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G874 (b): "Pix aqui. Cartão? Abra no navegador." saiu do passo 1 (Entrega) e fica só
// no passo 3 (Pagamento), dentro do app, enquanto o cartão não está marcado.

const { EARLY_PIX, EARLY_CARD_ASK, EARLY_CARD_LINK } = await import("../lib/inapp.ts");
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const view = read("components/checkout/CheckoutView.tsx");

/** O trecho de um passo: do StepCard dele até o próximo `step === STEP_`. */
function stepBlock(name) {
  const start = view.indexOf(`{step === ${name} && (`);
  assert.ok(start > 0, name);
  const end = view.indexOf("{step === STEP_", start + 10);
  return view.slice(start, end > 0 ? end : undefined);
}

test("o texto do aviso não mudou", () => {
  assert.equal(`${EARLY_PIX} ${EARLY_CARD_ASK} ${EARLY_CARD_LINK}.`, "Pix aqui. Cartão? Abra no navegador.");
});

test("passo 1 (Entrega), 2 (Dados) e 4 (Revisão): sem o aviso cedo", () => {
  for (const name of ["STEP_DELIVERY", "STEP_BUYER", "STEP_REVIEW"]) {
    assert.doesNotMatch(stepBlock(name), /InAppEarlyNotice|EARLY_PIX/, name);
  }
});

test("passo 3 (Pagamento): o aviso cedo só dentro do app e sem o cartão marcado", () => {
  const pay = stepBlock("STEP_PAYMENT");
  assert.match(pay, /\{inApp && !cardOutside && <InAppEarlyNotice tried=\{outsideTried\} onOpenBrowser=\{openOutside\} \/>\}/);
  // Com o cartão marcado, fica só o aviso do cartão, que já existia.
  assert.match(view, /const inAppNotice =\s*inApp && cardOutside \?/);
  assert.match(pay, /\{inAppNotice\}/);
});

test("o toque no Pagamento leva o carrinho, a entrega e os dados (rascunho), como o aviso do cartão", () => {
  const open = view.slice(view.indexOf("const openOutside = () =>"), view.indexOf("const copyCartLink"));
  assert.match(open, /if \(reached < STEP_PAYMENT\) \{[\s\S]*?return;\s*\}\s*saving\.current = true;\s*void saveDraft\(currentDraft\(\)\)/);
});
