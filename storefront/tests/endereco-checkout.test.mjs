import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const view = readFileSync(path.join(root, "components/checkout/CheckoutView.tsx"), "utf8");

test("revisão: cada Alterar abre a sua etapa", () => {
  assert.match(view, /title="Seus dados" onEdit=\{\(\) => goTo\(STEP_BUYER\)\}/);
  assert.match(view, /title="Entrega" onEdit=\{\(\) => goTo\(STEP_DELIVERY\)\}/);
  assert.match(view, /title="Pagamento" onEdit=\{\(\) => goTo\(STEP_PAYMENT\)\}/);
  assert.ok(!/goTo\(\d\)/.test(view), "sem número de etapa solto");
});
