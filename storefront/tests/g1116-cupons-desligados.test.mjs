import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1116: com o serviço de cupom desligado, o servidor recusa o pedido com cupom com
// 409 cupons_desligados. Texto e regras do Designer (design.md, seção "G1116").
const { orderErrorText, replyBody, COUPONS_DOWN, COUPONS_OFF, COUPONS_OFF_ERROR } = await import("../lib/checkout.ts");
const tela = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8");
const envio = tela.slice(tela.indexOf('const res = await fetch("/api/pedido"'), tela.indexOf("const whatsapp = () =>"));
const TEXTO = "Os cupons estão pausados agora. Nada foi cobrado. Tire o cupom para seguir ou feche pelo WhatsApp.";
const DOWN = "Os cupons estão fora do ar. Nada foi cobrado. Tente de novo, tire o cupom ou feche pelo WhatsApp.";
const GENERICO = "Não foi possível criar o pedido. Tente de novo em instantes.";

function ramo(codigo) {
  const at = envio.indexOf(`} else if (data.error === ${codigo}) {`);
  assert.ok(at > 0, `ramo ${codigo}`);
  return envio.slice(at, envio.indexOf("} else", at + 10));
}

test("409 cupons_desligados mostra o texto exato do Designer, nunca o texto cru do servidor", async () => {
  assert.equal(COUPONS_OFF_ERROR, "cupons_desligados");
  assert.equal(COUPONS_OFF, TEXTO);
  assert.equal(TEXTO.length, 98);
  assert.equal(orderErrorText("cupons_desligados"), TEXTO);
  const data = await replyBody(Response.json({ error: "cupons_desligados" }, { status: 409 }));
  assert.equal(orderErrorText(data.error), TEXTO);
  // O aviso sai pelo mesmo orderErrorNotice do COUPONS_DOWN, sem texto próprio na tela.
  const r = ramo("COUPONS_OFF_ERROR");
  assert.match(r, /setNotice\(orderErrorNotice\(data\.error, data\.previousOrder\)\);/);
  assert.doesNotMatch(r, /indisponíveis|data\.message/);
  assert.doesNotMatch(TEXTO, /Tente de novo|em instantes|avisa/i);
});

test("o 502 cupons_indisponiveis segue igual: COUPONS_DOWN, sem ramo próprio", () => {
  assert.equal(COUPONS_DOWN, DOWN);
  assert.equal(orderErrorText("cupons_indisponiveis"), DOWN);
  assert.equal(orderErrorText("cupons indisponíveis no momento"), DOWN);
  assert.doesNotMatch(envio, /cupons_indisponiveis/);
  assert.equal(orderErrorText("cupons_desligados_x"), GENERICO);
  assert.equal(orderErrorText("cupons desligados"), GENERICO);
});

test("os outros 409 de cupom ficam iguais à main", () => {
  // O ramo do coupon_invalid, letra por letra como na main.
  assert.equal(
    ramo('"coupon_invalid"'),
    `} else if (data.error === "coupon_invalid") {
        trackCouponError(data.message ?? "coupon_invalid");
        setSelectedCoupons([]);
        setPromo(null);
        setCouponsVersion((n) => n + 1);
        setNotice(data.message ?? "Esse cupom não pôde ser aplicado. Confira seus cupons e tente de novo.");
      `,
  );
  // O ramo do cupons_desligados vem depois do coupon_invalid e não pega outro código.
  assert.ok(envio.indexOf('data.error === "coupon_invalid"') < envio.indexOf("data.error === COUPONS_OFF_ERROR"));
  assert.equal(orderErrorText("coupon_invalid"), GENERICO);
});

test("os cupons escolhidos não se apagam sozinhos; a lista recarrega e o erro é medido", () => {
  const r = ramo("COUPONS_OFF_ERROR");
  assert.match(r, /trackCouponError\(COUPONS_OFF_ERROR\);/);
  assert.match(r, /setCouponsVersion\(\(n\) => n \+ 1\);/);
  assert.doesNotMatch(r, /setSelectedCoupons|setPromo/);
  // A recarga mantém o cupom que ainda está na lista.
  assert.match(tela, /setSelectedCoupons\(\(prev\) => prev\.filter\(\(id\) => found\.some\(\(c\) => c\.id === id\)\)\);/);
});
