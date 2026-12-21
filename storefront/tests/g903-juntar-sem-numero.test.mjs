import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// G903: o número do pedido do "Juntar com pedido" fica só na tela. Nada dele vai ao
// GA4 (shipping_tier), ao dataLayer, ao Meta nem ao console.

process.env.NEXT_PUBLIC_GA_ID = "G-TESTE";
process.env.NEXT_PUBLIC_META_PIXEL_ID = "123";
process.env.NODE_ENV = "production";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const view = readFileSync(path.join(root, "components/checkout/CheckoutView.tsx"), "utf8");
const { measuredTier, JOIN_TIER, PICKUP_TIER } = await import("../lib/checkout.ts");

const NUMERO = "48213";
const NA_TELA = `Junto com o pedido #${NUMERO}`;

function storage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
  };
}

// O mesmo arranjo de tests/medicao.test.mjs: GA e Pixel de verdade, com um fbq que só anota.
async function checkoutPage() {
  const w = { location: new URL("https://www.collectatcg.com.br/checkout"), localStorage: storage(), dataLayer: undefined };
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
  const fb = [];
  w.dataLayer = [["js"], ["config", "G-TESTE"]];
  w.gtag = () => {};
  ga.gaFlush();
  const doc = { createElement: () => ({}), getElementsByTagName: () => [{ parentNode: { insertBefore() {} } }] };
  vm.runInNewContext(pixel.pixelBootScript("123"), { window: w, document: doc, fbq: (...a) => w.fbq(...a) });
  for (const a of w.fbq.queue) fb.push(Array.from(a));
  w.fbq.queue.length = 0;
  w.fbq.callMethod = (...a) => fb.push(a);
  return { w, analytics, fb };
}

const line = { slug: "etb", sku: "s", name: "ETB", kind: "sealed", seller: "Collecta", meta: "", price: 140000, qty: 1 };

test("G903: o \"juntar\" vai ao GA com nome fixo, sem o número; os outros modos não mudam", () => {
  assert.equal(JOIN_TIER, "Junto com outro pedido");
  assert.equal(measuredTier("join", NA_TELA), JOIN_TIER);
  assert.equal(measuredTier("join", "Junto com outro pedido"), JOIN_TIER);
  assert.ok(!/\d/.test(measuredTier("join", NA_TELA)));
  assert.equal(measuredTier("pickup", "Retirada na loja"), PICKUP_TIER);
  assert.equal(measuredTier("ship", "Frete · SEDEX"), "Frete · SEDEX");
  assert.equal(measuredTier("vault", "Guardar no meu cofre"), "Guardar no meu cofre");
});

test("G903: add_shipping_info do juntar chega ao dataLayer sem o número, e o Meta não recebe o evento", async () => {
  const p = await checkoutPage();
  const fbBefore = p.fb.length;
  p.analytics.trackAddShippingInfo([line], 140000, measuredTier("join", NA_TELA));
  const ev = p.w.dataLayer.at(-1);
  assert.equal(ev[0], "event");
  assert.equal(ev[1], "add_shipping_info");
  assert.equal(ev[2].shipping_tier, JOIN_TIER);
  assert.ok(!JSON.stringify(p.w.dataLayer).includes(NUMERO), "o número não entra no dataLayer");
  // add_shipping_info não é evento do Pixel: nada novo no fbq, e nada com o número.
  assert.equal(p.fb.length, fbBefore);
  assert.ok(!JSON.stringify(p.fb).includes(NUMERO));
  assert.ok(!String(p.w.location.href).includes(NUMERO));
});

test("G903: o envio ao GA tira qualquer \"#123\" do shipping_tier, sem mexer no nome do frete", async () => {
  const p = await checkoutPage();
  p.analytics.trackAddShippingInfo([line], 140000, NA_TELA);
  assert.equal(p.w.dataLayer.at(-1)[2].shipping_tier, "Junto com o pedido");
  p.analytics.trackAddShippingInfo([line], 140000, "Frete · SEDEX 10");
  assert.equal(p.w.dataLayer.at(-1)[2].shipping_tier, "Frete · SEDEX 10");
  assert.ok(!JSON.stringify(p.w.dataLayer).includes(NUMERO));
});

test("G903: o checkout mede pelo measuredTier, a tela segue com o número, e o número não vai ao console", () => {
  const calls = view.match(/trackAddShippingInfo\([^\n]*\);/g) ?? [];
  assert.deepEqual(calls, ["trackAddShippingInfo(lines, totalCents, measuredTier(mode, shippingLabel(mode, chosen, joinOrder)));"]);
  // Na tela, o texto continua o mesmo (Lead, 21/12).
  assert.match(view, /return joinOrder \? `Junto com o pedido #\$\{joinOrder\}` : "Junto com outro pedido";/);
  assert.ok(!/console\./.test(view), "o checkout não escreve no console");
  // Toda linha que cita o joinOrder e mede, navega ou guarda passa pelo nome fixo.
  const risky = /track|gtag|fbq|dataLayer|location|router|history|console|Sentry|localStorage/;
  const leaks = view
    .split("\n")
    .filter((l) => l.includes("joinOrder") && risky.test(l) && !l.includes("measuredTier("));
  assert.deepEqual(leaks, []);
});
