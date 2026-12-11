import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";

process.env.NEXT_PUBLIC_GA_ID = "G-TESTE";
process.env.NEXT_PUBLIC_META_PIXEL_ID = "123";
process.env.NODE_ENV = "production";

function storage(broken = false) {
  const m = new Map();
  const guard = (f) => (...a) => {
    if (broken) throw new Error("bloqueado");
    return f(...a);
  };
  return {
    getItem: guard((k) => (m.has(k) ? m.get(k) : null)),
    setItem: guard((k, v) => void m.set(k, String(v))),
    removeItem: guard((k) => void m.delete(k)),
  };
}

// Uma página nova: módulos novos, window novo; o armazenamento pode continuar.
let n = 0;
async function page({ url = "https://www.collectatcg.com.br/", local = storage(), session = storage() } = {}) {
  const w = { location: new URL(url), localStorage: local, dataLayer: undefined };
  globalThis.window = w;
  globalThis.sessionStorage = session;
  const measure = await import("../lib/measure.ts");
  vm.runInNewContext(measure.measureBootScript(measure.measuredHosts("https://www.collectatcg.com.br"), "G-TESTE"), {
    window: w,
    URLSearchParams,
  });
  n += 1;
  // os módulos guardam fila: cada página recebe cópias novas
  const ga = await import(`../lib/ga.ts`);
  const pixel = await import(`../lib/meta-pixel.ts`);
  const analytics = await import(`../lib/analytics.ts`);
  const promo = await import(`../lib/promo-analytics.ts`);
  const once = await import(`../lib/checkout-once.ts`);
  const fb = [];
  return {
    w, ga, pixel, analytics, promo, once, fb,
    startGA() {
      w.dataLayer = [["js"], ["config", "G-TESTE"]];
      w.gtag = () => {};
      ga.gaFlush();
    },
    // roda o script de verdade do Pixel, com um fbq que só anota
    startPixel() {
      const doc = { createElement: () => ({}), getElementsByTagName: () => [{ parentNode: { insertBefore() {} } }] };
      vm.runInNewContext(pixel.pixelBootScript("123"), { window: w, document: doc, fbq: (...a) => w.fbq(...a) });
      if (w.fbq) {
        for (const a of w.fbq.queue) fb.push(Array.from(a));
        w.fbq.queue.length = 0;
        w.fbq.callMethod = (...a) => fb.push(a);
      }
    },
    gaNames: () => (w.dataLayer ?? []).map((e) => (e[0] === "event" ? e[1] : e[0])),
    fbNames: () => fb.map((e) => (e[0] === "track" ? e[1] : e[0])),
  };
}

const item = { item_id: "etb", item_name: "ETB", item_category2: "sealed", price: 1400, quantity: 1 };
const line = { slug: "etb", sku: "s", name: "ETB", kind: "sealed", seller: "Collecta", meta: "", price: 140000, qty: 1 };
const bought = [{ name: "ETB", kind: "sealed", qty: 1, unitBRL: 1400 }];

test("entrada direta: view_item sai depois do config e ViewContent depois do PageView", async () => {
  const p = await page();
  p.analytics.trackViewItem(item); // efeito da página, antes dos scripts
  p.startPixel();
  p.startGA();
  assert.deepEqual(p.gaNames(), ["js", "config", "view_item"]);
  assert.deepEqual(p.fbNames(), ["init", "PageView", "ViewContent"]);
  assert.equal(p.fb[2][2].content_ids[0], "etb");
});

test("navegação interna: cada evento sai uma vez, na hora", async () => {
  const p = await page();
  p.startPixel();
  p.startGA();
  p.analytics.trackViewItem(item);
  p.analytics.trackAddToCart(item);
  assert.deepEqual(p.gaNames(), ["js", "config", "view_item", "add_to_cart"]);
  assert.deepEqual(p.fbNames(), ["init", "PageView", "ViewContent", "AddToCart"]);
});

test("percurso inteiro: PageView, AddToCart e Purchase seguem, begin_checkout uma vez", async () => {
  const p = await page();
  p.startPixel();
  p.startGA();
  p.analytics.trackViewItem(item);
  p.analytics.trackAddToCart(item);
  p.promo.trackAddToCartFrom(item, "popup_saida");
  p.analytics.trackViewCart([line]);
  p.analytics.trackBeginCheckout([line], 140000); // clique no carrinho
  p.analytics.trackBeginCheckout([line], 140000); // abertura do checkout
  p.analytics.trackAddShippingInfo([line], 140000, "PAC");
  p.analytics.trackAddPaymentInfo([line], 140000, "pix");
  p.analytics.trackGenerateLead(140000, "mercadopago");
  p.analytics.trackPurchase("abc", bought, 1400, 0);
  assert.deepEqual(p.gaNames().slice(2), [
    "view_item", "add_to_cart", "add_to_cart", "view_cart", "begin_checkout",
    "add_shipping_info", "add_payment_info", "generate_lead", "purchase",
  ]);
  assert.deepEqual(p.fbNames(), [
    "init", "PageView", "ViewContent", "AddToCart", "AddToCart", "InitiateCheckout", "AddPaymentInfo", "Lead", "Purchase",
  ]);
  const purchase = p.fb.at(-1);
  assert.deepEqual(purchase[3], { eventID: "pedido-abc" });
  assert.equal(purchase[2].value, 1400);
  assert.equal(p.w.dataLayer.at(-1)[2].transaction_id, "abc");
});

test("Purchase na volta do Mercado Pago, antes dos scripts, não se perde e guarda o eventID", async () => {
  const p = await page({ url: "https://www.collectatcg.com.br/pedido/abc" });
  p.analytics.trackPurchase("abc", bought, 1400, 0);
  p.startPixel();
  p.startGA();
  assert.deepEqual(p.gaNames(), ["js", "config", "purchase"]);
  assert.deepEqual(p.fbNames(), ["init", "PageView", "Purchase"]);
  assert.deepEqual(p.fb[2][3], { eventID: "pedido-abc" });
});

test("begin_checkout: recarregar não conta; carrinho esvaziado conta de novo", async () => {
  const session = storage();
  let p = await page({ session });
  p.once.resetBeginCheckout();
  p.startPixel();
  p.startGA();
  p.analytics.trackBeginCheckout([line], 140000);
  p = await page({ session });
  p.startPixel();
  p.startGA();
  p.analytics.trackBeginCheckout([line], 140000);
  assert.deepEqual(p.gaNames(), ["js", "config"]);
  p.once.resetBeginCheckout();
  p.analytics.trackBeginCheckout([line], 140000);
  assert.deepEqual(p.gaNames(), ["js", "config", "begin_checkout"]);
  assert.deepEqual(p.fbNames(), ["init", "PageView", "InitiateCheckout"]);
});

test("begin_checkout: outra aba conta outra vez; sem armazenamento conta uma por página", async () => {
  const a = await page();
  a.once.resetBeginCheckout();
  assert.equal(a.once.firstBeginCheckout(), true);
  const b = await page();
  assert.equal(b.once.firstBeginCheckout(), true);
  const c = await page({ session: storage(true) });
  c.once.resetBeginCheckout();
  assert.equal(c.once.firstBeginCheckout(), true);
  assert.equal(c.once.firstBeginCheckout(), false);
});

test("não medir: grava no navegador, vale nas próximas páginas e desliga GA e Pixel", async () => {
  const local = storage();
  let p = await page({ url: "https://www.collectatcg.com.br/?nao-medir=1", local });
  assert.equal(p.w.__collectaMedir, false);
  assert.equal(p.w["ga-disable-G-TESTE"], true);
  p = await page({ local });
  assert.equal(p.w.__collectaMedir, false);
  p.analytics.trackViewItem(item);
  p.startPixel();
  p.startGA();
  p.analytics.trackAddToCart(item);
  p.promo.trackAddToCartFrom(item, "popup_saida");
  p.analytics.trackPurchase("abc", bought, 1400, 0);
  assert.equal(p.w.fbq, undefined);
  assert.deepEqual(p.gaNames(), ["js", "config"]);
  p = await page({ url: "https://www.collectatcg.com.br/?nao-medir=0", local });
  assert.equal(p.w.__collectaMedir, true);
  assert.equal(p.w["ga-disable-G-TESTE"], undefined);
  p = await page({ local });
  assert.equal(p.w.__collectaMedir, true);
});

test("domínio: mede na loja com e sem www, não mede em prévia nem em localhost", async () => {
  for (const [url, on] of [
    ["https://www.collectatcg.com.br/selado", true],
    ["https://collectatcg.com.br/", true],
    ["https://collecta-deals-git-x.vercel.app/", false],
    ["http://localhost:3005/", false],
    ["https://collectatcg.com.br.exemplo.com/", false],
  ]) {
    assert.equal((await page({ url })).w.__collectaMedir, on, url);
  }
});

test("na dúvida mede: sem armazenamento, ou se o script não rodou", async () => {
  const p = await page({ local: storage(true) });
  assert.equal(p.w.__collectaMedir, true);
  delete p.w.__collectaMedir;
  p.startPixel();
  p.startGA();
  p.analytics.trackAddToCart(item);
  assert.deepEqual(p.gaNames(), ["js", "config", "add_to_cart"]);
  assert.deepEqual(p.fbNames(), ["init", "PageView", "AddToCart"]);
});

test("bloqueador: sem GA e sem Pixel nada quebra e a fila não cresce sem fim", async () => {
  const p = await page();
  for (let i = 0; i < 200; i++) p.analytics.trackAddToCart(item);
  assert.equal(p.w.__collectaPixelFila.length, 50);
  p.startGA();
  assert.equal(p.gaNames().filter((x) => x === "add_to_cart").length, 50);
});

test("compra: fechou antes de o GA carregar, conta na volta; confirmada, não repete", async () => {
  const { purchaseOnce } = await import("../lib/purchase-once.ts");
  const local = storage();
  globalThis.localStorage = local;
  const abrir = (p) =>
    purchaseOnce("collecta.purchase.abc", (sent) => p.analytics.trackPurchase("abc", bought, 1400, 0, sent));

  // 1ª volta: o Pixel carrega, a pessoa fecha antes do GA
  let p = await page({ local });
  p.startPixel();
  abrir(p);
  assert.deepEqual(p.fbNames(), ["init", "PageView", "Purchase"]);
  assert.equal(local.getItem("collecta.purchase.abc"), "pixel");
  p.ga.gaFlush();

  // 2ª volta: sai no GA, o Pixel não repete
  p = await page({ local });
  p.startPixel();
  p.startGA();
  p.w.dataLayer.length = 0;
  abrir(p);
  assert.deepEqual(p.gaNames(), ["purchase"]);
  assert.deepEqual(p.fbNames(), ["init", "PageView"]);
  p.w.dataLayer.at(-1)[2].event_callback();
  assert.equal(local.getItem("collecta.purchase.abc"), "1");

  // 3ª volta: nada
  p = await page({ local });
  p.startPixel();
  p.startGA();
  p.w.dataLayer.length = 0;
  abrir(p);
  assert.deepEqual(p.gaNames(), []);
});

test("compra: pedido já marcado pela regra antiga e navegador sem armazenamento não contam", async () => {
  const { purchaseOnce } = await import("../lib/purchase-once.ts");
  let vezes = 0;
  const local = storage();
  local.setItem("k", "1");
  globalThis.localStorage = local;
  purchaseOnce("k", () => vezes++);
  globalThis.localStorage = storage(true);
  purchaseOnce("k2", () => vezes++);
  assert.equal(vezes, 0);
});

test("barra do selado: o mesmo add_to_cart, com a marca no GA4 e no Pixel; sem marca, nada novo", async () => {
  const p = await page();
  p.startPixel();
  p.startGA();
  p.analytics.trackAddToCart(item);
  p.analytics.trackAddToCart(item, "barra_selado");
  const [pagina, barra] = p.w.dataLayer.filter((e) => e[1] === "add_to_cart").map((e) => e[2]);
  assert.equal(pagina.item_list_name, undefined);
  assert.equal(barra.item_list_name, "barra_selado");
  assert.equal(barra.items[0].item_list_name, "barra_selado");
  assert.deepEqual([barra.value, barra.items[0].item_id, barra.items[0].quantity], [pagina.value, pagina.items[0].item_id, pagina.items[0].quantity]);
  const pixel = p.fb.filter((e) => e[1] === "AddToCart").map((e) => e[2].content_category);
  assert.equal(pixel.at(-1), "barra_selado");
  assert.notEqual(pixel.at(-2), "barra_selado");
});
