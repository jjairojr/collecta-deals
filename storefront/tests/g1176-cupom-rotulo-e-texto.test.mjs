import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";

// G1176: o texto do cupom na tela muda, e o rótulo da medição (coupon_error.reason) fica.
// O servidor manda message (tela) e reason (rótulo). Sem reason, o rótulo é o message.

process.env.STOREFRONT_API = "http://servidor.teste";
process.env.STOREFRONT_TOKEN = "teste";
process.env.NEXT_PUBLIC_GA_ID = "G-TESTE";

// A sessão vira um dublê: o código vazio ou longo responde antes de olhar a sessão.
let sessaoLida = 0;
globalThis.__sessaoLida = () => sessaoLida++;
const SESSAO = `data:text/javascript,${encodeURIComponent(
  "export async function sessionUser() { globalThis.__sessaoLida(); return null; }",
)}`;
registerHooks({
  resolve(spec, ctx, next) {
    return spec === "@/lib/session" ? { url: SESSAO, shortCircuit: true } : next(spec, ctx);
  },
});

const { CouponError, couponErrorReason, couponReplyReason, promoCheckError } = await import("../lib/coupons.ts");
const { orderErrorText } = await import("../lib/checkout.ts");
const W = { location: new URL("https://www.collectatcg.com.br/checkout"), localStorage: undefined };
globalThis.window = W;
globalThis.sessionStorage = undefined;
const ga = await import("../lib/ga.ts");
const { trackCouponError } = await import("../lib/analytics.ts");
const cupom = await import("../app/api/cupom/route.ts");

const VELHO = "Cupom não encontrado";
const NOVO = "Não achamos esse cupom. Confira o código e digite de novo.";
const GENERICO = "Não foi possível criar o pedido. Tente de novo em instantes.";

// A medição de verdade (lib/analytics.ts), com o GA trocado por um registro (tests/hooks.mjs).
function medido(fn) {
  W.dataLayer = [["js"], ["config", "G-TESTE"]];
  W.gtag = () => {};
  ga.gaFlush();
  fn();
  return W.dataLayer
    .filter((e) => e[0] === "event" && e[1] === "coupon_error")
    .map((e) => e[2].reason);
}

test("G1176.1 ao aplicar: a tela mostra o message e a medição leva o reason", () => {
  const err = promoCheckError({ error: "coupon_invalid", reason: VELHO, message: NOVO });
  assert.ok(err instanceof CouponError);
  assert.equal(err.message, NOVO);
  assert.deepEqual(medido(() => trackCouponError(couponErrorReason(err))), [VELHO]);
});

test("G1176.2 servidor de hoje, sem reason: o rótulo continua o texto, como antes", () => {
  const err = promoCheckError({ error: "coupon_invalid", message: VELHO });
  assert.equal(err.message, VELHO);
  assert.equal(couponErrorReason(err), VELHO);
  const sessao = promoCheckError({ error: "login_required" });
  assert.equal(sessao.message, "Sua sessão expirou. Entre de novo para usar cupons.");
  assert.equal(couponErrorReason(sessao), sessao.message);
  assert.equal(promoCheckError({}).message, "Esse cupom não pôde ser aplicado.");
  assert.equal(couponErrorReason(new Error("x")), "x");
  assert.equal(couponErrorReason("não é erro"), "Esse cupom não pôde ser aplicado.");
});

test("G1176.3 ao pagar (coupon_invalid no pedido): reason, senão message, senão o código", () => {
  assert.deepEqual(medido(() => trackCouponError(couponReplyReason({ reason: VELHO, message: NOVO }))), [VELHO]);
  assert.equal(couponReplyReason({ message: VELHO }), VELHO);
  assert.equal(couponReplyReason({}), "coupon_invalid");
});

test("G1176.4 o checkout mede pelo rótulo nos 3 lugares, nunca pelo texto", () => {
  const src = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8");
  assert.equal(src.match(/trackCouponError\(couponErrorReason\(err\)\)/g)?.length, 2);
  assert.equal(src.match(/trackCouponError\(couponReplyReason\(data\)\)/g)?.length, 1);
  // G1187: o checkPromo mudou para lib/coupons.ts; a recusa segue pelo promoCheckError.
  const lib = readFileSync(new URL("../lib/coupons.ts", import.meta.url), "utf8");
  assert.equal(lib.match(/throw promoCheckError\(data\)/g)?.length, 1);
  assert.doesNotMatch(src, /trackCouponError\((message|data\.message|err\.message)/);
});

test("G1176.5 /api/cupom com código vazio ou longo: texto novo na tela, rótulo antigo", async () => {
  for (const code of ["   ", "X".repeat(41)]) {
    const res = await cupom.POST(
      new Request("http://loja.teste/api/cupom", { method: "POST", body: JSON.stringify({ code }) }),
    );
    assert.equal(res.status, 409);
    assert.deepEqual(await res.json(), { error: "coupon_invalid", reason: VELHO, message: NOVO });
  }
  assert.equal(sessaoLida, 0);
});

test("G1176.6 os 2 códigos do pedido ganham texto próprio, não o genérico", () => {
  assert.equal(
    orderErrorText("cupons indisponíveis no momento"),
    "Não conseguimos conferir seus cupons agora. Nada foi cobrado. Tente de novo ou siga sem eles: em Pagamento, toque em Alterar e tire os cupons.",
  );
  assert.equal(orderErrorText("forma de pagamento inválida"), "Escolha Pix ou cartão de novo e tente outra vez. Nada foi cobrado.");
  assert.equal(orderErrorText("outro código"), GENERICO);
});
