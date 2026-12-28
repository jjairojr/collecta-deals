// G1446: quem volta à aba depois de 30 min parada abria uma sessão nova no GA sem page_view e
// sem utm, e a compra caía em "(not set)". Agora o primeiro evento depois da pausa vai precedido
// de um page_view com a utm da entrada DAQUELA aba (sessionStorage), nunca a do cookie de 7 dias.
import "./hooks.mjs";
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";

process.env.NEXT_PUBLIC_GA_ID = "G-TESTE";
process.env.NEXT_PUBLIC_META_PIXEL_ID = "123";
process.env.NODE_ENV = "production";

const MIN = 60 * 1000;
const T0 = Date.UTC(2026, 11, 28, 15, 0, 0);
const ADS = "utm_source=meta&utm_medium=paid&utm_campaign=etb-natal&utm_content=video-1";
// O cookie de origem de 7 dias de uma visita de anúncio de dias atrás.
const ORIGIN_COOKIE = "collecta_origem=" + encodeURIComponent("utm_source=meta&utm_medium=paid&utm_campaign=antiga");

function storage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
  };
}

// Uma página nova numa aba: módulos novos (o ga.ts guarda a hora do último envio).
let n = 0;
async function page({ url = "https://www.collectatcg.com.br/", session = storage(), cookie = "", medir = true } = {}) {
  const w = { location: new URL(url), localStorage: storage(), dataLayer: undefined };
  if (!medir) w.__collectaMedir = false;
  globalThis.window = w;
  globalThis.sessionStorage = session;
  globalThis.document = { title: "Collecta TCG", cookie };
  n += 1;
  const ga = await import(`../lib/ga.ts?aba=${n}`);
  const pixel = await import(`../lib/meta-pixel.ts?aba=${n}`);
  const fb = [];
  return {
    w, ga, session, fb,
    startGA() {
      w.dataLayer = [["js"], ["config", "G-TESTE"]];
      w.gtag = () => {};
      ga.gaFlush();
    },
    startPixel() {
      const doc = { createElement: () => ({}), getElementsByTagName: () => [{ parentNode: { insertBefore() {} } }] };
      vm.runInNewContext(pixel.pixelBootScript("123"), { window: w, document: doc, fbq: (...a) => w.fbq(...a) });
      for (const a of w.fbq.queue) fb.push(Array.from(a));
      w.fbq.queue.length = 0;
      w.fbq.callMethod = (...a) => fb.push(a);
    },
    events: () => (w.dataLayer ?? []).filter((e) => e[0] === "event").map((e) => e[1]),
    pageViews: () => (w.dataLayer ?? []).filter((e) => e[0] === "event" && e[1] === "page_view").map((e) => e[2]),
    fbNames: () => fb.map((e) => (e[0] === "track" ? e[1] : e[0])),
  };
}

function utmOf(pv) {
  const q = new URL(pv.page_location).searchParams;
  return Object.fromEntries([...q].filter(([k]) => k.startsWith("utm_")));
}

test.beforeEach(() => mock.timers.enable({ apis: ["Date"], now: T0 }));
test.afterEach(() => mock.timers.reset());

test("(a) aba parada 31 min: o page_view sai antes do próximo evento, com a utm da entrada", async () => {
  const p = await page({ url: `https://www.collectatcg.com.br/selado/etb-natal?${ADS}` });
  p.startGA();
  p.ga.gaSend("view_item", { value: 1400 });
  mock.timers.tick(31 * MIN);
  p.ga.gaSend("begin_checkout", { value: 1400 });
  assert.deepEqual(p.events(), ["view_item", "page_view", "begin_checkout"]);
  const [pv] = p.pageViews();
  assert.deepEqual(utmOf(pv), {
    utm_source: "meta", utm_medium: "paid", utm_campaign: "etb-natal", utm_content: "video-1",
  });
  assert.equal(new URL(pv.page_location).pathname, "/selado/etb-natal");
  assert.equal(pv.page_title, "Collecta TCG");
  // um page_view só: o evento seguinte não repete
  p.ga.gaSend("add_shipping_info", {});
  assert.deepEqual(p.events(), ["view_item", "page_view", "begin_checkout", "add_shipping_info"]);
});

test("(b) aba nova sem utm de entrada: o page_view sai sem utm, mesmo com o cookie de origem", async () => {
  const p = await page({ url: "https://www.collectatcg.com.br/selado/etb-natal", cookie: ORIGIN_COOKIE });
  p.startGA();
  mock.timers.tick(31 * MIN);
  p.ga.gaSend("add_to_cart", {});
  assert.deepEqual(p.events(), ["page_view", "add_to_cart"]);
  const [pv] = p.pageViews();
  assert.deepEqual(utmOf(pv), {});
  assert.equal(pv.page_location, "https://www.collectatcg.com.br/selado/etb-natal");
  assert.doesNotMatch(JSON.stringify(p.w.dataLayer), /antiga/);
});

test("29 min parada: nenhum page_view a mais", async () => {
  const p = await page({ url: `https://www.collectatcg.com.br/?${ADS}` });
  p.startGA();
  mock.timers.tick(29 * MIN);
  p.ga.gaSend("view_item", {});
  mock.timers.tick(29 * MIN);
  p.ga.gaSend("add_to_cart", {});
  assert.deepEqual(p.events(), ["view_item", "add_to_cart"]);
});

test("30 min contam a partir do último evento, não da entrada", async () => {
  const p = await page({ url: `https://www.collectatcg.com.br/?${ADS}` });
  p.startGA();
  mock.timers.tick(20 * MIN);
  p.ga.gaSend("view_item", {});
  mock.timers.tick(20 * MIN);
  p.ga.gaSend("add_to_cart", {});
  mock.timers.tick(30 * MIN);
  p.ga.gaSend("begin_checkout", {});
  assert.deepEqual(p.events(), ["view_item", "add_to_cart", "page_view", "begin_checkout"]);
});

test("outra página da mesma aba: vale a utm da entrada, não a do endereço de agora", async () => {
  const session = storage();
  const first = await page({ url: `https://www.collectatcg.com.br/?${ADS}`, session });
  first.startGA();
  // a pessoa abre outra página na mesma aba, com outra utm e sem utm nenhuma
  const p = await page({ url: "https://www.collectatcg.com.br/checkout?utm_source=whatsapp#passo-3", session });
  p.startGA();
  mock.timers.tick(31 * MIN);
  p.ga.gaSend("add_payment_info", {});
  const [pv] = p.pageViews();
  assert.equal(utmOf(pv).utm_source, "meta");
  assert.equal(utmOf(pv).utm_campaign, "etb-natal");
  assert.equal(new URL(pv.page_location).hash, "");
  assert.equal(new URL(pv.page_location).pathname, "/checkout");
});

test("aba que entrou sem utm não ganha a utm de uma página seguinte", async () => {
  const session = storage();
  const first = await page({ url: "https://www.collectatcg.com.br/", session });
  first.startGA();
  const p = await page({ url: `https://www.collectatcg.com.br/checkout?${ADS}`, session });
  p.startGA();
  mock.timers.tick(31 * MIN);
  p.ga.gaSend("add_payment_info", {});
  assert.deepEqual(utmOf(p.pageViews()[0]), {});
});

test("utm com @ (e-mail colado) não vai ao GA", async () => {
  const p = await page({ url: "https://www.collectatcg.com.br/?utm_source=meta&utm_term=fulano%40mail.com" });
  p.startGA();
  mock.timers.tick(31 * MIN);
  p.ga.gaSend("view_item", {});
  assert.deepEqual(utmOf(p.pageViews()[0]), { utm_source: "meta" });
});

test("o Pixel não ganha PageView a mais na volta", async () => {
  const p = await page({ url: `https://www.collectatcg.com.br/?${ADS}` });
  p.startPixel();
  p.startGA();
  const analytics = await import(`../lib/analytics.ts?aba=${n}`);
  mock.timers.tick(31 * MIN);
  analytics.trackViewItem({ item_id: "etb", item_name: "ETB", item_category2: "sealed", price: 1400, quantity: 1 });
  assert.ok(p.fbNames().includes("ViewContent"), "o evento do Pixel saiu");
  assert.equal(p.fbNames().filter((x) => x === "PageView").length, 1, "só o PageView do carregamento");
});

test("?nao-medir: nada vai ao GA, nem o page_view da volta", async () => {
  const p = await page({ url: `https://www.collectatcg.com.br/?${ADS}`, medir: false });
  p.startGA();
  mock.timers.tick(31 * MIN);
  p.ga.gaSend("view_item", {});
  assert.deepEqual(p.events(), []);
});

test("sem sessionStorage: o page_view da volta sai, sem utm", async () => {
  const p = await page({ url: `https://www.collectatcg.com.br/?${ADS}` });
  globalThis.sessionStorage = {
    getItem() { throw new Error("bloqueado"); },
    setItem() { throw new Error("bloqueado"); },
    removeItem() { throw new Error("bloqueado"); },
  };
  const ga = await import(`../lib/ga.ts?aba=${n}-sem`);
  p.startGA();
  ga.gaFlush();
  mock.timers.tick(31 * MIN);
  ga.gaSend("view_item", {});
  const pv = p.pageViews();
  assert.equal(pv.length, 1);
  assert.deepEqual(utmOf(pv[0]), {});
});
