import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1114-A: o servidor responde 502 cupons_indisponiveis quando o sistema de cupons não
// responde. O servidor antigo mandava o texto "cupons indisponíveis no momento".
const { orderErrorText, replyBody, COUPONS_DOWN } = await import("../lib/checkout.ts");
const tela = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8");
const GENERICO = "Não foi possível criar o pedido. Tente de novo em instantes.";
// Texto do Designer (design.md, seção "G1114").
const TEXTO = "Os cupons estão fora do ar. Nada foi cobrado. Tente de novo, tire o cupom ou feche pelo WhatsApp.";

test("o código novo e o texto antigo do servidor mostram o mesmo aviso", () => {
  assert.equal(COUPONS_DOWN, TEXTO);
  assert.equal(orderErrorText("cupons_indisponiveis"), TEXTO);
  assert.equal(orderErrorText("cupons indisponíveis no momento"), TEXTO);
});

test("o aviso diz que nada foi cobrado e oferece o WhatsApp, sem prometer contato", () => {
  assert.match(TEXTO, /Nada foi cobrado\./);
  assert.match(TEXTO, /WhatsApp/);
  assert.doesNotMatch(TEXTO, /avisa|em instantes|liberad/i);
});

test("erro desconhecido continua no texto genérico", () => {
  assert.equal(orderErrorText("cupons_indisponiveis_x"), GENERICO);
  assert.equal(orderErrorText("cupons indisponíveis"), GENERICO);
  assert.equal(orderErrorText(undefined), GENERICO);
});

test("o 502 do servidor chega ao aviso pelo caminho dos erros sem tratamento próprio", async () => {
  const data = await replyBody(Response.json({ error: "cupons_indisponiveis" }, { status: 502 }));
  assert.deepEqual(data, { error: "cupons_indisponiveis" });
  // cupons_indisponiveis não tem ramo próprio no envio: cai no orderErrorNotice, que usa o orderErrorText.
  const envio = tela.slice(tela.indexOf('const res = await fetch("/api/pedido"'), tela.indexOf("const whatsapp = () =>"));
  assert.doesNotMatch(envio, /cupons_indisponiveis/);
  assert.match(envio, /\} else \{\s*setNotice\(orderErrorNotice\(data\.error, data\.previousOrder\)\);/);
});
