import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";

// G1440 (CEO, aprovado pelo Jairo 28/12): o código promocional vale sem conta, com o CPF da
// etapa 2; o cupom de indicação segue só com conta. O carrinho mostra a linha do ANONOVO10
// até 04/01/2027 23:59 de São Paulo, e a etapa 3 já traz o código no campo, sem aplicar.

process.env.STOREFRONT_API = "http://servidor.teste";
process.env.STOREFRONT_TOKEN = "teste";
process.env.NEXT_PUBLIC_GA_ID = "G-TESTE";

// A sessão vira um dublê: globalThis.__sessao é a conta (ou null, visitante).
globalThis.__sessao = null;
const SESSAO = `data:text/javascript,${encodeURIComponent(
  "export async function sessionUser() { return globalThis.__sessao; }",
)}`;
registerHooks({
  resolve(spec, ctx, next) {
    return spec === "@/lib/session" ? { url: SESSAO, shortCircuit: true } : next(spec, ctx);
  },
});

const { checkPromo, CouponError, couponErrorReason, PROMO_CPF_INVALID, PROMO_CPF_INVALID_GA, PROMO_TOO_MANY, PROMO_TOO_MANY_GA, PROMO_UNCHECKED } =
  await import("../lib/coupons.ts");
const { AD_PROMO_CODE, AD_PROMO_LINE, AD_PROMO_TEXT, adPromoOn } = await import("../lib/ad-promo.ts");
const { allowCouponTry, resetCouponTries, COUPON_TRIES, COUPON_WINDOW_MS } = await import("../lib/coupon-try-limit.ts");
const cupom = await import("../app/api/cupom/route.ts");
const pedido = await import("../app/api/pedido/route.ts");

const ler = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
const LINHAS = [{ sku: "KIT-6", qty: 1 }];
const CONTA = { token: "t", user: { id: "conta-1", displayName: "Teste" } };
// CPF de exemplo, válido pela conta dos dígitos (não é de ninguém da loja).
const CPF = "529.982.247-25";

/** Troca o fetch e guarda cada chamada (url e corpo). */
function gravar(res = () => Response.json({ code: "ANONOVO10", kind: "percent", percentBps: 1000 })) {
  const chamadas = [];
  globalThis.fetch = async (url, init = {}) => {
    chamadas.push({ url: String(url), body: init.body ? JSON.parse(init.body) : null, headers: init.headers });
    return res();
  };
  return chamadas;
}

function pedirCupom(body, ip = "203.0.113.7") {
  return cupom.POST(
    new Request("https://www.collectatcg.com.br/api/cupom", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": `${ip}, 10.0.0.1` },
      body: JSON.stringify(body),
    }),
  );
}

test("G1440: a linha do carrinho vale até 04/01/2027 23:59 de São Paulo e some depois", () => {
  // Texto da Designer (design.md, "G1440 · textos do cupom sem login").
  assert.equal(AD_PROMO_LINE, "Cupom ANONOVO10: 10% de desconto até 04/01. Use na etapa de pagamento.");
  assert.equal(AD_PROMO_TEXT, "10% de desconto até 04/01. Use na etapa de pagamento.");
  assert.equal(AD_PROMO_CODE, "ANONOVO10");
  assert.equal(adPromoOn(Date.parse("2026-12-28T02:00:00-03:00")), true);
  assert.equal(adPromoOn(Date.parse("2027-01-04T23:59:00-03:00")), true);
  assert.equal(adPromoOn(Date.parse("2027-01-04T23:59:59-03:00")), true);
  assert.equal(adPromoOn(Date.parse("2027-01-05T00:00:00-03:00")), false);
  // Mesma hora em UTC: 05/01 02:59 UTC ainda vale; 03:00 UTC já não.
  assert.equal(adPromoOn(Date.parse("2027-01-05T02:59:59Z")), true);
  assert.equal(adPromoOn(Date.parse("2027-01-05T03:00:00Z")), false);
  assert.equal(adPromoOn(Date.parse("2027-02-01T12:00:00-03:00")), false);
});

test("G1440: o carrinho mostra a linha só pela hora do navegador, e a etapa 3 preenche sem aplicar", () => {
  const cart = ler("components/cart/CartView.tsx");
  assert.match(cart, /setOn\(adPromoOn\(\)\)/, "a hora é a do navegador, depois de montar");
  // Logo abaixo da linha de retirada, no estilo dela; só o código em destaque.
  const linha = cart.slice(cart.indexOf("Retirando na loja em Goiânia"), cart.indexOf("{note &&"));
  assert.match(
    linha,
    /\{adPromo && \(\s*<p className="mt-2 text-xs text-white">\s*Cupom <span className="font-bold text-brand-soft">\{AD_PROMO_CODE\}<\/span>: \{AD_PROMO_TEXT\}\s*<\/p>\s*\)\}/,
  );
  const view = ler("components/checkout/CheckoutView.tsx");
  const preenche = view.slice(view.indexOf("const adPromoFilled"), view.indexOf("const applyPromo"));
  assert.match(preenche, /step !== STEP_PAYMENT/);
  assert.match(preenche, /!promo && promoInput === "" && adPromoOn\(\)/);
  assert.match(preenche, /setPromoInput\(AD_PROMO_CODE\)/);
  assert.doesNotMatch(preenche, /applyPromo|checkPromo|setPromo\(/, "preenche, não aplica");
});

test("G1440: etapa 3 mostra o campo do código para visitante; o login fica só para indicação", () => {
  const view = ler("components/checkout/CheckoutView.tsx");
  const bloco = view.slice(view.indexOf('<h3 className="mb-3 font-pixel text-[9px] text-brand-soft">CUPONS</h3>'), view.indexOf("{step === STEP_REVIEW &&"));
  assert.match(bloco, /Entre com sua conta Collecta\s*<\/Link>\{" "\}\s*para usar cupons de indicação\./);
  assert.doesNotMatch(bloco, /cupons de desconto e de indicação/);
  // O campo sai do ramo de quem tem conta: vale para visitante e para conta com cupons lidos.
  const campo = bloco.indexOf('label="Tem um código?"');
  const condicao = bloco.indexOf('{(accountStatus === "anon" || coupons !== null) && (');
  assert.ok(condicao > 0 && condicao < campo, "o campo fica sob a condição nova");
  assert.ok(bloco.indexOf("CARREGANDO CUPONS") < condicao, "a conta carregando segue sem o campo");
  // O CPF só vai sem conta, e só um CPF que confere.
  assert.match(view, /const promoCPF = accountStatus === "anon" && validCPF\(buyer\.cpf\) \? digits\(buyer\.cpf\) : undefined;/);
  assert.equal((view.match(/checkPromo\(code, lines, promoCPF\)/g) ?? []).length, 2, "aplicar e conferir de novo");
});

test("G1440: checkPromo manda o CPF só quando recebe", async () => {
  let chamadas = gravar();
  await checkPromo("ANONOVO10", LINHAS, "52998224725");
  assert.deepEqual(chamadas[0].body, { code: "ANONOVO10", lines: LINHAS, cpf: "52998224725" });
  chamadas = gravar();
  await checkPromo("ANONOVO10", LINHAS);
  assert.deepEqual(chamadas[0].body, { code: "ANONOVO10", lines: LINHAS }, "com conta, o corpo de antes");
});

test("G1440: a recusa por CPF repetido aparece com o texto do servidor e o rótulo à parte", async () => {
  gravar(() =>
    Response.json(
      {
        error: "coupon_invalid",
        reason: "Cupom já usado neste CPF",
        message: "Este cupom já foi usado com este CPF. Ele vale uma vez por pessoa.",
      },
      { status: 409 },
    ),
  );
  await assert.rejects(checkPromo("ANONOVO10", LINHAS, "52998224725"), (err) => {
    assert.ok(err instanceof CouponError);
    assert.equal(err.message, "Este cupom já foi usado com este CPF. Ele vale uma vez por pessoa.");
    assert.equal(couponErrorReason(err), "Cupom já usado neste CPF");
    return true;
  });
});

test("G1440: muitas tentativas mostram o texto da Designer, com rótulo próprio", async () => {
  assert.equal(PROMO_TOO_MANY, "Muitas tentativas. Espere alguns minutos e tente de novo.");
  assert.notEqual(PROMO_TOO_MANY, PROMO_UNCHECKED);
  gravar(() => Response.json({ error: "muitas_tentativas" }, { status: 429 }));
  await assert.rejects(checkPromo("ANONOVO10", LINHAS, "52998224725"), (err) => {
    assert.equal(err.message, PROMO_TOO_MANY);
    assert.equal(couponErrorReason(err), PROMO_TOO_MANY_GA);
    return true;
  });
});

test("G1440: CPF recusado pelo servidor (400) pede para conferir o CPF, e o código não entra", async () => {
  assert.equal(PROMO_CPF_INVALID, "Confira o CPF da etapa anterior. Ele parece ter algum número errado.");
  gravar(() => Response.json({ error: "cpf inválido" }, { status: 400 }));
  await assert.rejects(checkPromo("ANONOVO10", LINHAS, "11111111111"), (err) => {
    assert.ok(err instanceof CouponError);
    assert.equal(err.message, PROMO_CPF_INVALID);
    assert.equal(couponErrorReason(err), PROMO_CPF_INVALID_GA);
    return true;
  });
  // Outro 400 (corpo inválido) continua a recusa de sempre.
  gravar(() => Response.json({ error: "pedido inválido" }, { status: 400 }));
  await assert.rejects(checkPromo("ANONOVO10", LINHAS), (err) => {
    assert.notEqual(err.message, PROMO_CPF_INVALID);
    return true;
  });
});

test("G1440: /api/cupom sem conta confere sem collectaUserId e com o CPF só em dígitos", async () => {
  resetCouponTries();
  globalThis.__sessao = null;
  let chamadas = gravar();
  let res = await pedirCupom({ code: "ANONOVO10", lines: LINHAS, cpf: CPF });
  assert.equal(res.status, 200);
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].url, "http://servidor.teste/api/promos/check");
  assert.deepEqual(chamadas[0].body, { code: "ANONOVO10", cpf: "52998224725", lines: LINHAS });
  // CPF incompleto ou ausente: não vai (o pedido confere de novo com o CPF do comprador).
  for (const cpf of ["123", "", undefined, 52998224725]) {
    chamadas = gravar();
    res = await pedirCupom({ code: "ANONOVO10", lines: LINHAS, cpf });
    assert.equal(res.status, 200);
    assert.deepEqual(chamadas[0].body, { code: "ANONOVO10", lines: LINHAS });
  }
  // A recusa do servidor passa como veio (409 com reason e message).
  gravar(() => Response.json({ error: "coupon_invalid", reason: "Cupom já usado neste CPF", message: "x" }, { status: 409 }));
  res = await pedirCupom({ code: "ANONOVO10", lines: LINHAS, cpf: CPF });
  assert.equal(res.status, 409);
  assert.equal((await res.json()).reason, "Cupom já usado neste CPF");
});

test("G1440: /api/cupom com conta não muda (sem CPF, com a conta, sem teto por IP)", async () => {
  resetCouponTries();
  globalThis.__sessao = CONTA;
  try {
    for (let i = 0; i < COUPON_TRIES + 3; i++) {
      const chamadas = gravar();
      const res = await pedirCupom({ code: "ANONOVO10", lines: LINHAS, cpf: CPF });
      assert.equal(res.status, 200);
      assert.deepEqual(chamadas[0].body, { code: "ANONOVO10", collectaUserId: "conta-1", lines: LINHAS });
    }
  } finally {
    globalThis.__sessao = null;
  }
});

test("G1440: sem conta, cada IP tem um teto de tentativas", async () => {
  resetCouponTries();
  globalThis.__sessao = null;
  for (let i = 0; i < COUPON_TRIES; i++) {
    gravar();
    assert.equal((await pedirCupom({ code: "ANONOVO10", lines: LINHAS, cpf: CPF })).status, 200);
  }
  const chamadas = gravar();
  const res = await pedirCupom({ code: "ANONOVO10", lines: LINHAS, cpf: CPF });
  assert.equal(res.status, 429);
  assert.deepEqual(await res.json(), { error: "muitas_tentativas" });
  assert.equal(chamadas.length, 0, "não pergunta ao servidor");
  gravar();
  assert.equal((await pedirCupom({ code: "ANONOVO10", lines: LINHAS, cpf: CPF }, "198.51.100.9")).status, 200, "outro IP passa");

  // A janela anda: depois de COUPON_WINDOW_MS, o mesmo IP volta a passar.
  resetCouponTries();
  const t0 = 1_000_000;
  for (let i = 0; i < COUPON_TRIES; i++) {
    assert.equal(allowCouponTry("ip", t0 + i), true);
  }
  assert.equal(allowCouponTry("ip", t0 + COUPON_TRIES), false);
  assert.equal(allowCouponTry("ip", t0 + COUPON_WINDOW_MS + COUPON_TRIES), true);
  assert.equal(allowCouponTry("", t0), true, "sem IP não junta todo mundo");
});

test("G1440: /api/pedido aceita código sem conta; cupom de indicação segue só com conta", async () => {
  globalThis.__sessao = null;
  const pedir = (body) =>
    pedido.POST(
      new Request("https://www.collectatcg.com.br/api/pedido", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
  let chamadas = gravar(() => Response.json({ id: "abc" }));
  let res = await pedir({ lines: LINHAS, promoCode: "ANONOVO10", promoSkus: ["KIT-6"], couponIds: [] });
  assert.equal(res.status, 200);
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].body.promoCode, "ANONOVO10");
  assert.equal(chamadas[0].body.collectaUserId, "");

  chamadas = gravar();
  res = await pedir({ lines: LINHAS, couponIds: ["c1"], promoCode: "" });
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), { error: "login_required" });
  assert.equal(chamadas.length, 0);
});
