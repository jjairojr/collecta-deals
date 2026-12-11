import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const tela = readFileSync(new URL("../components/checkout/OrderStatusView.tsx", import.meta.url), "utf8");
const plano = tela.replace(/\s+/g, " ");
const numero = (nome) => Number(tela.match(new RegExp(`const ${nome} = (\\d+);`))[1]);

test("loja sem resposta: tenta mais 3 vezes, de 3 em 3 s, e o aviso sai em até 15 s", () => {
  assert.equal(numero("RETRIES"), 3);
  assert.equal(numero("RETRY_MS"), 3000);
  assert.ok(numero("RETRIES") * numero("RETRY_MS") < numero("GIVE_UP_MS"), "as três cabem antes de desistir");
  assert.ok(numero("GIVE_UP_MS") < 15000);
});

test("o aviso diz para não pagar de novo, com TENTAR DE NOVO e o WhatsApp", () => {
  const aviso = plano.slice(plano.indexOf('if (phase === "unreachable")'), plano.indexOf('if (phase === "loading" || !order)'));
  for (const t of [
    "SEM RESPOSTA DA LOJA",
    "Não conseguimos abrir seu pedido",
    "Se você já pagou, não pague de novo.",
    "Guarde este endereço e tente abrir a página outra vez em instantes.",
    "TENTAR DE NOVO",
    "Falar no WhatsApp",
    'role="alert"',
  ]) {
    assert.ok(aviso.includes(t), t);
  }
  // o código do pedido não entra no link do WhatsApp, que a medição registra
  assert.match(aviso, /href=\{STORE_WHATSAPP_URL\}/);
});

test("até abrir, toda tentativa leva o pagamento: é ele que confirma o pedido na volta do Mercado Pago", () => {
  assert.ok(tela.includes("paymentID && !opened.current"));
  assert.ok(tela.includes("opened.current = true"));
});
