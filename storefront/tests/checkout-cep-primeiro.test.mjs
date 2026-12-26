import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { STEPS, STEP_DELIVERY, STEP_BUYER, STEP_PAYMENT, STEP_REVIEW } = await import("../lib/checkout-steps.ts");
const view = readFileSync(path.join(root, "components/checkout/CheckoutView.tsx"), "utf8");

test("checkout: entrega (CEP e frete) é a 1ª etapa, antes dos dados pessoais", () => {
  assert.deepEqual(
    STEPS.map((s) => s.label),
    // G1291: rótulos curtos dos passos 3 e 4; os títulos dos cartões seguem "Pagamento" e "Revisão".
    ["Entrega", "Dados", "Pagar", "Revisar"],
  );
  assert.deepEqual(
    STEPS.map((s) => s.n),
    [1, 2, 3, 4],
  );
  assert.equal(STEP_DELIVERY, 1);
  assert.ok(STEP_DELIVERY < STEP_BUYER && STEP_BUYER < STEP_PAYMENT && STEP_PAYMENT < STEP_REVIEW);
});

test("checkout: cada cartão aparece na etapa certa", () => {
  // O cartão de entrega (com o campo de CEP) e o de dados usam as constantes, não números soltos.
  assert.match(view, /step === STEP_DELIVERY && \(\s*<StepCard step=\{STEP_DELIVERY\} title=\{deliveryTitle\}/);
  assert.match(view, /step === STEP_BUYER && \(\s*<StepCard step=\{STEP_BUYER\} title="Seus dados"/);
  const delivery = view.indexOf("<StepCard step={STEP_DELIVERY}");
  const cep = view.indexOf('name="cep"');
  const buyer = view.indexOf('title="Seus dados"');
  assert.ok(delivery > 0 && cep > delivery, "o campo de CEP fica no cartão de entrega");
  assert.ok(!(cep > buyer && buyer > delivery), "o CEP não fica no cartão de dados");
});

test("checkout: validação segue a etapa, e o frete que muda volta para a entrega", () => {
  assert.match(view, /if \(step === STEP_BUYER\) \{\s*const be = validateBuyer\(buyer\)/);
  assert.match(view, /else if \(step === STEP_DELIVERY\) \{\s*const ae = mode === "ship"/);
  assert.match(view, /data\.error === "shipping_changed"[\s\S]{0,400}setStep\(STEP_DELIVERY\)/);
  // O pagamento ainda confere dados e endereço juntos antes de abrir o Mercado Pago.
  assert.match(view, /const submit = async \(\) => \{\s*const be = validateBuyer\(buyer\);\s*const ae = mode === "ship"/);
  assert.ok(!/step === [12]\b/.test(view), "sem número de etapa solto para entrega ou dados");
});
