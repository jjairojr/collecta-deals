import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// Lote de medição do checkout: G1442 (checkout_problem com passo e campo), G1445 (`coupon`
// na compra do site) e G1447 (`conta` sim/não no begin_checkout e na compra).
process.env.NEXT_PUBLIC_GA_ID = "G-TESTE";
process.env.NEXT_PUBLIC_META_PIXEL_ID = "123";
process.env.NODE_ENV = "production";

const ler = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");

function storage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
  };
}

async function page() {
  const w = { location: new URL("https://www.collectatcg.com.br/"), localStorage: storage(), dataLayer: undefined };
  globalThis.window = w;
  globalThis.sessionStorage = storage();
  const measure = await import("../lib/measure.ts");
  vm.runInNewContext(measure.measureBootScript(measure.measuredHosts("https://www.collectatcg.com.br"), "G-TESTE"), {
    window: w,
    URLSearchParams,
  });
  const ga = await import("../lib/ga.ts");
  const pixel = await import("../lib/meta-pixel.ts");
  const analytics = await import("../lib/analytics.ts");
  const once = await import("../lib/checkout-once.ts");
  once.resetBeginCheckout();
  const fb = [];
  w.dataLayer = [["js"], ["config", "G-TESTE"]];
  w.gtag = () => {};
  ga.gaFlush();
  const doc = { createElement: () => ({}), getElementsByTagName: () => [{ parentNode: { insertBefore() {} } }] };
  vm.runInNewContext(pixel.pixelBootScript("123"), { window: w, document: doc, fbq: (...a) => w.fbq(...a) });
  for (const a of w.fbq.queue) fb.push(Array.from(a));
  w.fbq.queue.length = 0;
  w.fbq.callMethod = (...a) => fb.push(a);
  return {
    analytics,
    gaEvent: (name) => (w.dataLayer.findLast((e) => e[0] === "event" && e[1] === name) ?? [])[2],
    fbEvent: (name) => (fb.findLast((e) => e[0] === "track" && e[1] === name) ?? [])[2],
  };
}

const bought = [{ name: "ETB", kind: "sealed", qty: 1, unitBRL: 1400 }];
const line = { slug: "etb", sku: "s", name: "ETB", kind: "sealed", seller: "Collecta", meta: "", price: 140000, qty: 1 };

test("G1447: conta é sim com conta, não sem conta, e não vai enquanto a conta carrega", async () => {
  const { analytics } = await page();
  assert.equal(analytics.accountParam("ready"), "sim");
  assert.equal(analytics.accountParam("anon"), "não");
  assert.equal(analytics.accountParam("loading"), undefined);
});

test("G1445: só o código promocional vai; o da carteira (IND-…) e o sem marca não vão", async () => {
  const { analytics } = await page();
  assert.equal(analytics.purchaseCoupon(undefined), undefined);
  assert.equal(analytics.purchaseCoupon([]), undefined);
  assert.equal(analytics.purchaseCoupon([{ code: "ANONOVO10", promo: true }]), "ANONOVO10");
  assert.equal(
    analytics.purchaseCoupon([{ code: "IND-AB12" }, { code: "IND-CD34" }, { code: " ANONOVO10 ", promo: true }]),
    "ANONOVO10",
  );
  assert.equal(analytics.purchaseCoupon([{ code: "IND-AB12" }]), undefined);
  // Sem a marca do servidor, nada vai: o site não adivinha qual código é por pessoa.
  assert.equal(analytics.purchaseCoupon([{ code: "ANONOVO10" }]), undefined);
  assert.equal(analytics.purchaseCoupon([{ code: "ANONOVO10", promo: false }]), undefined);
  // Mesmo marcado, um IND-… não vai.
  assert.equal(analytics.purchaseCoupon([{ code: "ind-ab12", promo: true }]), undefined);
  assert.equal(analytics.purchaseCoupon([{ code: "  ", promo: true }]), undefined);
});

test("compra: coupon e conta vão ao GA; o Pixel recebe a compra como antes", async () => {
  const p = await page();
  p.analytics.trackPurchase("abc", bought, 1400, 0, { coupon: "ANONOVO10", conta: "não" });
  const ga = p.gaEvent("purchase");
  assert.equal(ga.coupon, "ANONOVO10");
  assert.equal(ga.conta, "não");
  assert.equal(ga.transaction_id, "abc");
  const fb = p.fbEvent("Purchase");
  assert.equal("coupon" in fb, false);
  assert.equal("conta" in fb, false);
});

test("compra sem cupom e sem conta conhecida: os campos não aparecem", async () => {
  const p = await page();
  p.analytics.trackPurchase("abc", bought, 1400, 0);
  const ga = p.gaEvent("purchase");
  assert.equal("coupon" in ga, false);
  assert.equal("conta" in ga, false);
});

test("G1447: begin_checkout leva conta", async () => {
  const p = await page();
  p.analytics.trackBeginCheckout([line], 140000, undefined, "sim");
  assert.equal(p.gaEvent("begin_checkout").conta, "sim");
});

test("G1442: checkout_problem leva só o passo e o campo, e só no GA", async () => {
  const p = await page();
  p.analytics.trackCheckoutProblem(2, "shipping");
  assert.deepEqual(p.gaEvent("checkout_problem"), { step: 2, field: "shipping" });
  assert.equal(p.fbEvent("checkout_problem"), undefined);
});

test("as telas ligam os eventos", () => {
  const checkout = ler("components/checkout/CheckoutView.tsx");
  assert.match(checkout, /const showProblem = \(at: StepNumber, p: Problem\) => \{\s*trackCheckoutProblem\(at, p\.field\);/);
  const pedido = ler("components/checkout/OrderStatusView.tsx");
  assert.match(pedido, /if \(!order \|\| bought\.current \|\| accountStatus === "loading"\) \{\s*return;/);
  assert.match(pedido, /coupon: purchaseCoupon\(order\.coupons\),\s*conta: accountParam\(accountStatus\),/);
  // O carrinho limpa sem esperar a conta.
  assert.match(pedido, /if \(!order \|\| settled\.current\) \{/);
});

// G1445 (Lead 25955): o código de indicação nunca vai ao GA nem ao Pixel, também no
// apply_coupon e no remove_coupon. O promocional segue indo.
test("G1445: apply_coupon e remove_coupon levam só o código promocional", async () => {
  const { analytics, gaEvent, fbEvent } = await page();
  analytics.trackApplyCoupon("ANONOVO10", 2994);
  assert.deepEqual(gaEvent("apply_coupon"), { currency: "BRL", coupon: "ANONOVO10", discount: 29.94 });
  analytics.trackApplyCoupon("IND-ABC123", 1000);
  assert.deepEqual(gaEvent("apply_coupon"), { currency: "BRL", discount: 10 });
  analytics.trackApplyCoupon(" ind-abc123 ", 1000);
  assert.deepEqual(gaEvent("apply_coupon"), { currency: "BRL", discount: 10 });
  analytics.trackApplyCoupon(undefined, 500);
  assert.deepEqual(gaEvent("apply_coupon"), { currency: "BRL", discount: 5 });
  analytics.trackRemoveCoupon("ANONOVO10");
  assert.deepEqual(gaEvent("remove_coupon"), { coupon: "ANONOVO10" });
  analytics.trackRemoveCoupon("IND-ABC123");
  assert.deepEqual(gaEvent("remove_coupon"), {});
  analytics.trackRemoveCoupon();
  assert.deepEqual(gaEvent("remove_coupon"), {});
  assert.equal(fbEvent("apply_coupon"), undefined, "cupom não vai ao Pixel");
  assert.equal(analytics.promoCodeOnly("  BEMVINDO "), "BEMVINDO");
  assert.equal(analytics.promoCodeOnly("   "), undefined);
  // Um IND-… marcado antes não esconde o promocional da compra.
  assert.equal(analytics.purchaseCoupon([{ code: "IND-AB12", promo: true }, { code: "ANONOVO10", promo: true }]), "ANONOVO10");
});

test("G1445: begin_checkout sai sem cupom, nas duas telas", () => {
  for (const arquivo of ["components/cart/CartView.tsx", "components/checkout/CheckoutView.tsx"]) {
    const chamadas = ler(arquivo).match(/trackBeginCheckout\([^)]*\)/g) ?? [];
    assert.ok(chamadas.length > 0, arquivo);
    for (const c of chamadas) assert.match(c, /^trackBeginCheckout\(lines, \w+, undefined,/, `${arquivo}: ${c}`);
  }
});

test("G1445: o cupom da carteira (indicação) não passa o código à medição", () => {
  const tela = ler("components/checkout/CheckoutView.tsx");
  const inicio = tela.indexOf("const toggleCoupon");
  const bloco = tela.slice(inicio, tela.indexOf("const applyPromo", inicio));
  assert.ok(inicio > 0 && bloco.length > 0);
  assert.doesNotMatch(bloco, /trackApplyCoupon\(c\.code/);
  assert.doesNotMatch(bloco, /trackRemoveCoupon\(c\.code/);
  assert.match(bloco, /trackApplyCoupon\(undefined, c\.valueCents\)/);
  assert.match(bloco, /trackRemoveCoupon\(\);/);
});
