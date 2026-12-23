import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const { shippingPending, shownTotal } = await import("../lib/quote-wait.ts");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const view = readFileSync(path.join(root, "components/checkout/CheckoutView.tsx"), "utf8");

test("G976: a troca do pagamento liga a espera antes de pintar, sem o total com o frete do outro", () => {
  // A cotação por CEP, e as dependências dela.
  const call = view.indexOf("quote(cepDigits, payloadLines, payment)");
  assert.ok(call > 0);
  const start = view.lastIndexOf("useEffect(() => {", call);
  const deps = "}, [joining, hasCEP, cepDigits, payloadLines, payment, quoteTries, cap]);";
  const end = view.indexOf(deps, call);
  assert.ok(end > call, "a cotação termina nessas dependências");
  // Logo depois dela, o useLayoutEffect liga a espera com a mesma condição e as mesmas dependências.
  const layout = view.indexOf("useLayoutEffect(() => {", end);
  assert.ok(layout > 0 && layout - end < 700, "o useLayoutEffect fica logo depois da cotação");
  const block = view.slice(layout, view.indexOf("]);", layout) + 3);
  // G977: a cotação já pronta deste método entra antes; sem ela, liga a espera.
  assert.match(block, /^useLayoutEffect\(\(\) => \{\s*reusedQuote\.current = null;\s*if \(!joining && hasCEP && payloadLines\.length > 0\) \{[^]*?return;\s*\}\s*setQuoting\(true\);\s*\}\s*\}, \[/);
  assert.ok(block.endsWith(deps), "mesmas dependências da cotação");
  assert.equal((view.match(/setQuoting\(true\)/g) ?? []).length, 2, "a cotação e o useLayoutEffect, só");
  // A condição é o contrário da saída da cotação.
  assert.match(view.slice(start, call), /if \(joining \|\| !hasCEP \|\| payloadLines\.length === 0\) \{/);
  // Com a espera ligada, o total sai sem o frete: R$ 715,00 no cartão, nunca R$ 737,50.
  assert.equal(shippingPending("ship", true, true), true);
  assert.equal(shownTotal(71500, 2250, 0, true), 71500);
  assert.equal(shownTotal(71500, 2750, 0, false), 74250);
});
