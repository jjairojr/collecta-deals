import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// G1441: o Pixel manda o id do catálogo do Meta (feedID do slug, o mesmo do meta.csv) nos
// 6 eventos com produto e no AddToCart das ofertas. G1434: a compra do GA leva o slug, como
// o view_item; pedido antigo, sem slug, fica com o nome. feedID agora roda no navegador.
process.env.NEXT_PUBLIC_GA_ID = "G-TESTE";
process.env.NEXT_PUBLIC_META_PIXEL_ID = "123";
process.env.NODE_ENV = "production";

const ler = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");

// O feedID de antes (lib/product-id.ts na main 1a695930), com o createHash do Node.
function antigo(slug) {
  if (slug.length <= 50) {
    return slug;
  }
  return `${slug.slice(0, 41)}-${createHash("sha1").update(slug).digest("hex").slice(0, 8)}`;
}

const LONGO = "onepiece-kalifa-alternate-art-op18-100-aa-alternate-art-nm";
const LONGO_ID = "onepiece-kalifa-alternate-art-op18-100-aa-8b5f8f48";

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
  const promo = await import("../lib/promo-analytics.ts");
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
    promo,
    gaEvent: (name) => (w.dataLayer.findLast((e) => e[0] === "event" && e[1] === name) ?? [])[2],
    fbEvent: (name) => (fb.findLast((e) => e[0] === "track" && e[1] === name) ?? [])[2],
  };
}

test("feedID no navegador dá o mesmo id de antes: curto, 50, 51, longo, acento e emoji", async () => {
  const { feedID, sha1Hex } = await import("../lib/feed-id.ts");
  const casos = [
    "",
    "etb",
    "a".repeat(50),
    "a".repeat(51),
    LONGO,
    "pokemon-pokémon-tcg-escarlate-e-violeta-evoluções-prismáticas-etb-pt",
    "carta-çãõéíú-".repeat(5),
    "x🎴y".repeat(20),
    "b".repeat(55),
    "c".repeat(56),
    "d".repeat(64),
    "e".repeat(119),
    "f".repeat(200),
  ];
  for (const s of casos) {
    assert.equal(feedID(s), antigo(s), s);
    assert.equal(sha1Hex(s), createHash("sha1").update(s).digest("hex"), s);
  }
  assert.equal(feedID(LONGO), LONGO_ID);
  assert.equal(feedID("a".repeat(50)), "a".repeat(50));
  assert.equal(feedID("a".repeat(51)).length, 50);
});

test("feedID bate com os 169 ids cortados do meta.csv no ar (27/12)", async () => {
  const { feedID } = await import("../lib/feed-id.ts");
  const pares = JSON.parse(ler("tests/g1441-meta-ids.json"));
  assert.equal(pares.length, 169);
  for (const [slug, id] of pares) {
    assert.ok(slug.length > 50, slug);
    assert.equal(feedID(slug), id, slug);
  }
});

test("feed e JSON-LD usam o mesmo feedID, e ele não depende do servidor", () => {
  const id = ler("lib/feed-id.ts");
  assert.doesNotMatch(id, /^\s*import\b/m, "feed-id.ts não importa nada (nem server-only nem node:crypto)");
  const produto = ler("lib/product-id.ts");
  assert.match(produto, /export \{ feedID \} from "@\/lib\/feed-id";/);
  assert.doesNotMatch(produto, /createHash|function feedID/);
});

test("os 6 eventos do Pixel mandam o id do catálogo; o GA segue com o slug", async () => {
  const p = await page();
  const a = p.analytics;
  const item = { item_id: LONGO, item_name: "Kalifa", item_category2: "single", price: 10, quantity: 2 };
  const line = { slug: LONGO, sku: "s", name: "Kalifa", kind: "single", seller: "Collecta", meta: "", price: 1000, qty: 2 };
  a.trackViewItem(item);
  a.trackAddToCart(item, "lista");
  a.trackAddToWishlist(item);
  a.trackBeginCheckout([line], 2000);
  a.trackAddPaymentInfo([line], 2000, "pix");
  a.trackPurchase("abc", [{ slug: LONGO, name: "Kalifa", kind: "single", qty: 2, unitBRL: 10 }], 20, 0);
  for (const nome of ["ViewContent", "AddToCart", "AddToWishlist", "InitiateCheckout", "AddPaymentInfo", "Purchase"]) {
    const fb = p.fbEvent(nome);
    assert.ok(fb, nome);
    assert.deepEqual(fb.content_ids, [LONGO_ID], nome);
    assert.deepEqual(fb.contents, [{ id: LONGO_ID, quantity: 2 }], nome);
  }
  for (const nome of ["view_item", "add_to_cart", "add_to_wishlist", "begin_checkout", "add_payment_info", "purchase"]) {
    assert.equal(p.gaEvent(nome).items[0].item_id, LONGO, nome);
  }
});

test("o AddToCart das ofertas manda o id do catálogo", async () => {
  const p = await page();
  const item = { item_id: LONGO, item_name: "Kalifa", item_category2: "single", price: 10, quantity: 1 };
  p.promo.trackAddToCartFrom(item, "banner_natal");
  const fb = p.fbEvent("AddToCart");
  assert.deepEqual(fb.content_ids, [LONGO_ID]);
  assert.deepEqual(fb.contents, [{ id: LONGO_ID, quantity: 1 }]);
  assert.equal(p.gaEvent("add_to_cart").items[0].item_id, LONGO);
});

test("compra: item_id é o slug; pedido antigo, sem slug, fica com o nome no GA e no Pixel", async () => {
  const p = await page();
  const nome = "(PT-BR) Desafio Reinado Delta (Kit Pré-Lançamento) com nome bem longo de verdade";
  p.analytics.trackPurchase(
    "abc",
    [
      { slug: "desafio-reinado-delta", name: "Desafio Reinado Delta", kind: "sealed", qty: 1, unitBRL: 10 },
      { name: nome, kind: "sealed", qty: 1, unitBRL: 5 },
    ],
    15,
    0,
  );
  const ga = p.gaEvent("purchase");
  assert.deepEqual(ga.items.map((i) => i.item_id), ["desafio-reinado-delta", nome]);
  assert.deepEqual(ga.items.map((i) => i.item_name), ["Desafio Reinado Delta", nome]);
  const fb = p.fbEvent("Purchase");
  assert.deepEqual(fb.content_ids, ["desafio-reinado-delta", nome]);
  assert.deepEqual(fb.contents.map((c) => c.id), ["desafio-reinado-delta", nome]);
});

test("a página do pedido passa o slug da linha para a compra", () => {
  const pedido = ler("components/checkout/OrderStatusView.tsx");
  assert.match(pedido, /order\.lines\.map\(\(l\) => \(\{\s*slug: l\.slug,\s*name: l\.name,/);
  assert.match(ler("lib/checkout.ts"), /slug\?: string;\s*name: string;\s*meta\?: string;\s*kind: ProductKind;/);
});
