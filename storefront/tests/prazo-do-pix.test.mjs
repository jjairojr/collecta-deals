import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G412: "Pague em até 1:59:46" se lia como hora do dia, e não dizia até quando nem o que vem depois.
const { pixValidUntil } = await import("../lib/pix-in-site.ts");
const painel = readFileSync(new URL("../components/checkout/PixPanel.tsx", import.meta.url), "utf8");
const tela = readFileSync(new URL("../components/checkout/OrderStatusView.tsx", import.meta.url), "utf8");

test("no mesmo dia, só a hora de Brasília, em 24 h", () => {
  // 00:58 em Brasília é 03:58 UTC; agora é 00:00 do mesmo dia em Brasília.
  assert.equal(pixValidUntil("2026-12-12T03:58:00Z", Date.parse("2026-12-12T03:00:00Z")), "Vale até 00:58. Depois, os itens voltam para a loja.");
  assert.equal(pixValidUntil("2026-12-11T18:05:00-03:00", Date.parse("2026-12-11T16:05:00-03:00")), "Vale até 18:05. Depois, os itens voltam para a loja.");
});

test("virando o dia, com a data antes da hora", () => {
  assert.equal(pixValidUntil("2026-12-12T00:58:00-03:00", Date.parse("2026-12-11T22:58:00-03:00")), "Vale até 12/12, 00:58. Depois, os itens voltam para a loja.");
});

test("sem prazo ou prazo estragado: sem a linha", () => {
  assert.equal(pixValidUntil(undefined), null);
  assert.equal(pixValidUntil(""), null);
  assert.equal(pixValidUntil("amanhã"), null);
});

test("o rótulo da contagem é Vence em, e a linha vem do prazo do pedido", () => {
  assert.match(painel, /text-muted">Vence em</);
  assert.doesNotMatch(painel, /Pague em até/);
  assert.match(painel, /const validUntil = pixValidUntil\(expiresAt\);/);
  assert.match(painel, /\{validUntil && <p className="mt-2 text-\[13px\] text-muted">\{validUntil\}<\/p>\}/);
  assert.match(tela, /expiresAt=\{order\.expiresAt\}/);
});

// G413: o passo 3 dizia só "Confira o valor e pague". O nome do recebedor espera confirmação.
test("o passo 3 diz o valor a conferir", () => {
  assert.match(painel, /<li>Confira se o valor é \{brl\(totalCents\)\} e pague\. Esta página muda sozinha quando o pagamento cair\.<\/li>/);
  assert.doesNotMatch(painel, /Confira o valor e pague/);
});
