import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 149: a página do pedido não promete o que a loja não faz. Textos do Designer
// (design.md, "Rodada (12/12): pós-compra").
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8").replace(/\s+/g, " ");

test("149.2: pendente que demora: não pague de novo, e nenhuma promessa de e-mail", () => {
  const tela = le("components/checkout/OrderStatusView.tsx");
  assert.ok(
    tela.includes(
      "Está demorando mais que o normal. Se você já pagou, não pague de novo: o pagamento ainda pode cair, e esta página muda sozinha.",
    ),
  );
  for (const f of ["components/checkout/OrderStatusView.tsx", "lib/order-waiting.ts", "lib/order-situation.ts", "lib/refused-text.ts"]) {
    assert.doesNotMatch(le(f), /e-mail|avisamos por/i, f);
  }
});
