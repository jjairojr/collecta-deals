import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 124 (G381): depois de uma recusa no cartão do site, o atalho "Prefere pagar na página do
// Mercado Pago?" some, no checkout e na página do pedido: a página cobraria sem conferir o
// estoque. Antes da recusa ele fica. Se o formulário não abrir, a saída pela página continua.
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const painel = le("components/checkout/CardPaymentPanel.tsx");

test("124: o atalho para a página do Mercado Pago só aparece antes de uma recusa", () => {
  assert.match(painel, /\{!refused && \(\s*<a\s+href=\{initPoint\}[^>]*>\s*Prefere pagar na página do Mercado Pago\?\s*<\/a>\s*\)\}/);
  assert.equal((painel.match(/Prefere pagar na página do Mercado Pago\?/g) ?? []).length, 1);
});

test("124: a recusa liga o refused no checkout, e a página do pedido já abre recusada", () => {
  assert.match(painel, /const \[refused, setRefused\] = useState\(afterRefusal\);/);
  assert.match(painel, /if \(outcome\.rejected\) \{\s*setRefused\(true\);/);
  const pedido = le("components/checkout/OrderStatusView.tsx");
  assert.match(pedido, /<CardPaymentPanel[\s\S]{0,400}\bafterRefusal\b/);
  // O checkout abre o cartão sem afterRefusal: antes da primeira recusa o atalho aparece.
  const checkout = le("components/checkout/CheckoutView.tsx");
  assert.match(checkout, /<CardPaymentPanel/);
  assert.doesNotMatch(checkout, /afterRefusal/);
});

test("124: formulário que não abre antes de uma recusa mantém a saída pela página do Mercado Pago", () => {
  // Depois de uma recusa, a saída passou a ser o carrinho (lote 125): ver formulario-e-429-depois-da-recusa.
  const bloco = painel.match(/\{!challenge && closed && \(([\s\S]*?)\n\s{8}\)\}/);
  assert.ok(bloco, "bloco do formulário fechado");
  assert.match(bloco[1], /<a href=\{initPoint\} className=\{BUTTON\}>\s*PAGAR NA PÁGINA DO MERCADO PAGO/);
});
