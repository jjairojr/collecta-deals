import "./hooks.mjs";
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import vm from "node:vm";

// G1447, ajuste do Lead (26023): o begin_checkout e a compra esperam a conta no máximo 1,5 s.
// Com a conta presa em "loading", o evento sai em 1,5 s, sem `conta`. Com a conta pronta
// antes, sai na hora, com `conta`. Sem Next e sem navegador: um React mínimo roda o gancho
// de verdade (lib/account-wait.ts) com o relógio falso do node.
process.env.NEXT_PUBLIC_GA_ID = "G-TESTE";
process.env.NEXT_PUBLIC_META_PIXEL_ID = "123";
process.env.NODE_ENV = "production";

const REACT = `data:text/javascript,${encodeURIComponent(
  "export const useState = (v) => globalThis.__react.useState(v);" +
    "export const useEffect = (f, d) => globalThis.__react.useEffect(f, d);" +
    "export const useRef = (v) => globalThis.__react.useRef(v);",
)}`;
registerHooks({
  resolve(spec, ctx, next) {
    return spec === "react" ? { url: REACT, shortCircuit: true } : next(spec, ctx);
  },
});

// Um React de um componente só: estado por posição, efeito quando a dependência muda,
// e um novo render a cada setState.
function mount(component) {
  const slots = [];
  const effects = [];
  let props;
  const render = () => {
    let s = 0;
    let e = 0;
    const jobs = [];
    globalThis.__react = {
      useState(init) {
        const k = s++;
        if (!(k in slots)) slots[k] = init;
        return [
          slots[k],
          (v) => {
            const nv = typeof v === "function" ? v(slots[k]) : v;
            if (!Object.is(nv, slots[k])) {
              slots[k] = nv;
              render();
            }
          },
        ];
      },
      useRef(init) {
        const k = s++;
        if (!(k in slots)) slots[k] = { current: init };
        return slots[k];
      },
      useEffect(fn, deps) {
        const k = e++;
        const prev = effects[k];
        if (!prev || deps.some((d, j) => !Object.is(d, prev.deps[j]))) {
          jobs.push(() => {
            prev?.cleanup?.();
            effects[k] = { deps, cleanup: fn() };
          });
        }
      },
    };
    component(props);
    for (const job of jobs) job();
  };
  return (p) => {
    props = p;
    render();
  };
}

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
  const ev = (name) => w.dataLayer.filter((e) => e[0] === "event" && e[1] === name).map((e) => e[2]);
  const px = (name) => fb.filter((e) => e[0] === "track" && e[1] === name).map((e) => e[2]);
  return { analytics, ev, px };
}

const { useAccountWait, ACCOUNT_WAIT_MS } = await import("../lib/account-wait.ts");
const { useRef, useEffect } = await import("react");

const line = { slug: "etb", sku: "s", name: "ETB", kind: "sealed", seller: "Collecta", meta: "", price: 140000, qty: 1 };
const bought = [{ name: "ETB", kind: "sealed", qty: 1, unitBRL: 1400 }];

// Os mesmos efeitos do CheckoutView (begin_checkout) e do OrderStatusView (compra).
function checkout(analytics) {
  return ({ accountStatus }) => {
    const accountReady = useAccountWait(accountStatus);
    const begun = useRef(false);
    useEffect(() => {
      if (!begun.current && accountReady) {
        begun.current = true;
        analytics.trackBeginCheckout([line], 140000, undefined, analytics.accountParam(accountStatus));
      }
    }, [accountStatus, accountReady]);
  };
}
function orderPage(analytics) {
  return ({ accountStatus }) => {
    const accountReady = useAccountWait(accountStatus);
    const sent = useRef(false);
    useEffect(() => {
      if (sent.current || !accountReady) {
        return;
      }
      sent.current = true;
      analytics.trackPurchase("abc", bought, 1400, 0, { conta: analytics.accountParam(accountStatus) });
    }, [accountStatus, accountReady]);
  };
}

test("o teto é 1,5 s", () => {
  assert.equal(ACCOUNT_WAIT_MS, 1500);
});

test("conta presa em loading: o begin_checkout sai em 1,5 s, sem conta, no GA e no Pixel", async (t) => {
  mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => mock.timers.reset());
  const { analytics, ev, px } = await page();
  const set = mount(checkout(analytics));
  set({ accountStatus: "loading" });
  mock.timers.tick(ACCOUNT_WAIT_MS - 1);
  assert.equal(ev("begin_checkout").length, 0);
  mock.timers.tick(1);
  assert.equal(ev("begin_checkout").length, 1);
  assert.equal("conta" in ev("begin_checkout")[0], false);
  assert.equal(px("InitiateCheckout").length, 1);
  // A conta que chega depois não manda outro.
  set({ accountStatus: "ready" });
  mock.timers.tick(5000);
  assert.equal(ev("begin_checkout").length, 1);
});

test("conta pronta antes do teto: o begin_checkout sai na hora, com conta, e uma vez só", async (t) => {
  mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => mock.timers.reset());
  const { analytics, ev } = await page();
  const set = mount(checkout(analytics));
  set({ accountStatus: "loading" });
  mock.timers.tick(400);
  assert.equal(ev("begin_checkout").length, 0);
  set({ accountStatus: "ready" });
  assert.equal(ev("begin_checkout").length, 1);
  assert.equal(ev("begin_checkout")[0].conta, "sim");
  mock.timers.tick(5000);
  assert.equal(ev("begin_checkout").length, 1);
});

test("visitante que responde antes: conta não; resposta imediata nem espera o relógio", async (t) => {
  mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => mock.timers.reset());
  const { analytics, ev } = await page();
  mount(checkout(analytics))({ accountStatus: "anon" });
  assert.equal(ev("begin_checkout").length, 1);
  assert.equal(ev("begin_checkout")[0].conta, "não");
});

test("conta presa em loading: a compra sai em 1,5 s, Purchase no Pixel e purchase no GA sem conta", async (t) => {
  mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => mock.timers.reset());
  const { analytics, ev, px } = await page();
  const set = mount(orderPage(analytics));
  set({ accountStatus: "loading" });
  mock.timers.tick(ACCOUNT_WAIT_MS - 1);
  assert.equal(px("Purchase").length, 0);
  assert.equal(ev("purchase").length, 0);
  mock.timers.tick(1);
  assert.equal(px("Purchase").length, 1);
  assert.equal(ev("purchase").length, 1);
  assert.equal("conta" in ev("purchase")[0], false);
});

test("conta pronta antes do teto: a compra leva conta", async (t) => {
  mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => mock.timers.reset());
  const { analytics, ev, px } = await page();
  const set = mount(orderPage(analytics));
  set({ accountStatus: "loading" });
  mock.timers.tick(900);
  set({ accountStatus: "anon" });
  assert.equal(px("Purchase").length, 1);
  assert.equal(ev("purchase")[0].conta, "não");
});

const ler = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");

test("o checkout e a página do pedido esperam pelo teto, não pela conta", () => {
  const checkoutSrc = ler("components/checkout/CheckoutView.tsx");
  assert.match(checkoutSrc, /const accountReady = useAccountWait\(accountStatus\);/);
  assert.match(checkoutSrc, /if \(!begun\.current && lines\.length > 0 && accountReady\) \{/);
  assert.match(checkoutSrc, /\}, \[lines, itemsCents, accountStatus, accountReady\]\);/);
  const pedido = ler("components/checkout/OrderStatusView.tsx");
  assert.match(pedido, /const accountReady = useAccountWait\(accountStatus\);/);
  assert.match(pedido, /if \(!order \|\| bought\.current \|\| !accountReady\) \{/);
  assert.match(pedido, /\}, \[order, accountStatus, accountReady\]\);/);
  // Nenhuma tela espera a conta sem teto.
  for (const src of [checkoutSrc, pedido, ler("components/cart/CartView.tsx")]) {
    assert.doesNotMatch(src, /accountStatus (?:!==|===) "loading"/);
  }
  // O carrinho manda no clique, sem esperar: carregando, sai sem conta.
  const cart = ler("components/cart/CartView.tsx");
  assert.match(cart, /trackBeginCheckout\(lines, total, undefined, accountParam\(accountStatus\)\)/);
});
