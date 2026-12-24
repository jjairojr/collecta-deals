import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";

// Lote 256 (item 4): os 3 eventos do empurrão para o frete grátis passam por send(), então
// respeitam o ?nao-medir=1 como todo evento.
process.env.NEXT_PUBLIC_GA_ID = "G-TESTE";
process.env.NODE_ENV = "production";

function storage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
  };
}

async function page(url) {
  const w = { location: new URL(url), localStorage: storage(), dataLayer: [["js"], ["config", "G-TESTE"]], gtag: () => {} };
  globalThis.window = w;
  const measure = await import("../lib/measure.ts");
  vm.runInNewContext(measure.measureBootScript(measure.measuredHosts("https://www.collectatcg.com.br"), "G-TESTE"), {
    window: w,
    URLSearchParams,
  });
  const analytics = await import("../lib/analytics.ts");
  const eventos = () => w.dataLayer.filter((e) => e[0] === "event").map((e) => [e[1], e[2]]);
  return { analytics, eventos };
}

test("4: os 3 eventos saem com os campos pedidos", async () => {
  const { analytics, eventos } = await page("https://www.collectatcg.com.br/carrinho");
  analytics.trackFreeShippingBarView("toast", 180);
  analytics.trackFreeShippingAddSuggested(
    { item_id: "carta-x", item_name: "Carta X", item_category2: "single", price: 12.5, quantity: 1 },
    180,
  );
  analytics.trackFreeShippingUnlocked("cart", 30000);
  const [vista, sugerida, liberado] = eventos();
  assert.deepEqual(vista, ["free_shipping_bar_view", { place: "toast", missing_brl: 180 }]);
  assert.equal(sugerida[0], "free_shipping_add_suggested");
  assert.equal(sugerida[1].item_id, "carta-x");
  assert.equal(sugerida[1].price, 12.5);
  assert.equal(sugerida[1].value, 12.5);
  assert.deepEqual(liberado, ["free_shipping_unlocked", { place: "cart", currency: "BRL", value: 300 }]);
});

test("4: com ?nao-medir=1 nenhum dos 3 sai", async () => {
  const { analytics, eventos } = await page("https://www.collectatcg.com.br/?nao-medir=1");
  analytics.trackFreeShippingBarView("cart", 10);
  analytics.trackFreeShippingAddSuggested(
    { item_id: "carta-x", item_name: "Carta X", item_category2: "single", price: 1, quantity: 1 },
    10,
  );
  analytics.trackFreeShippingUnlocked("toast", 30000);
  assert.deepEqual(eventos(), []);
});

test("4: liberado só num toque que cruza o mínimo, nunca ao abrir o carrinho guardado", async () => {
  const { crossedFreeShipping } = await import("../lib/free-shipping-nudge.ts");
  assert.equal(crossedFreeShipping(300, 29999, 30000, true), true);
  assert.equal(crossedFreeShipping(300, 12000, 31000, false), true); // + no carrinho
  assert.equal(crossedFreeShipping(300, 0, 31000, false), false); // o carrinho guardado entrou
  assert.equal(crossedFreeShipping(300, 0, 31000, true), true); // carrinho vazio, um toque
  assert.equal(crossedFreeShipping(300, 30000, 45000, true), false); // já era grátis
  assert.equal(crossedFreeShipping(300, 31000, 29000, true), false); // desceu
  assert.equal(crossedFreeShipping(0, 0, 31000, true), false); // sem mínimo
});

test("4: uma vez por tela e uma vez por sessão", () => {
  const src = readFileSync(new URL("../components/cart/FreeShippingNudge.tsx", import.meta.url), "utf8");
  assert.match(src, /if \(!shown \|\| viewed\.has\(place\)\) \{/);
  assert.match(src, /window\.sessionStorage\.getItem\(UNLOCKED_KEY\) === "1"/);
  assert.match(src, /window\.sessionStorage\.setItem\(UNLOCKED_KEY, "1"\)/);
  const toast = readFileSync(new URL("../components/cart/CartToast.tsx", import.meta.url), "utf8");
  // O aviso fica montado em toda página (layout): é ele que acompanha o total.
  assert.match(toast, /useFreeShippingUnlocked\(freeShippingMinBRL\);/);
  for (const [f, place] of [
    ["components/cart/CartToast.tsx", "toast"],
    ["components/cart/CartView.tsx", "cart"],
    ["components/checkout/CheckoutView.tsx", "checkout"],
  ]) {
    const s = readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
    assert.equal(s.match(new RegExp(`<BarViewEvent place="${place}"`, "g"))?.length, 1, f);
  }
});
