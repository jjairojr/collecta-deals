// Lote 249 (PR 1): "Ver frete e prazo" na página do selado.
import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";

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

// Página medida, como no ar: o evento sai pelo send() de sempre.
const w = {
  location: new URL("https://www.collectatcg.com.br/selado/pokemon/booster-teste"),
  localStorage: storage(),
  dataLayer: [["js"], ["config", "G-TESTE"]],
  gtag: () => {},
};
globalThis.window = w;
const measure = await import("../lib/measure.ts");
vm.runInNewContext(measure.measureBootScript(measure.measuredHosts("https://www.collectatcg.com.br"), "G-TESTE"), {
  window: w,
  URLSearchParams,
});

const { orderLines, quoteShipping } = await import("../lib/checkout.ts");
const { kitToCartLine, sealedToCartLine } = await import("../lib/cart-lines.ts");
const {
  QUOTE_WAIT_MS,
  cartQuotesOther,
  productQuote,
  productQuoteEvent,
  productQuoteKey,
  productQuoteLines,
  quoteTitle,
} = await import("../lib/product-shipping.ts");
const { trackProductShippingQuote } = await import("../lib/analytics.ts");

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const panel = read("components/product/ShippingQuote.tsx");
const page = read("components/product/SealedDetailView.tsx");

// Produto e kit inventados, no formato da loja.
const BOOSTER = {
  kind: "sealed",
  slug: "booster-teste",
  sku: "sealed|pokemon|booster teste|||",
  name: "Booster Teste",
  price: 3990,
  cardPrice: 4290,
  game: "pokemon",
  stockLeft: 40,
};
const KIT6 = { sku: "sealed|pokemon|booster teste|||#kit6", units: 6, price: 21900, cardPrice: 23400 };

const PAC = { serviceID: 1, name: "PAC", company: "Correios", priceBRL: 24.9, deliveryDays: 7 };
const SEDEX = { serviceID: 2, name: "SEDEX", company: "Correios", priceBRL: 39.8, deliveryDays: 3 };
const JADLOG = { serviceID: 3, name: ".Package", company: "Jadlog", priceBRL: 19.5, deliveryDays: 6 };
const PICKUP = { serviceID: -1, name: "Retirar na loja", company: "Collecta", priceBRL: 0, deliveryDays: 0 };
const JOIN = { serviceID: -2, name: "Junto com outro pedido", company: "Collecta", priceBRL: 0, deliveryDays: 0 };

test("o título diz a quantidade e se é kit", () => {
  assert.equal(quoteTitle(1, false), "FRETE PARA 1 UNIDADE");
  assert.equal(quoteTitle(3, false), "FRETE PARA 3 UNIDADES");
  assert.equal(quoteTitle(1, true), "FRETE PARA 1 KIT");
  assert.equal(quoteTitle(2, true), "FRETE PARA 2 KITS");
});

test("a página cota a mesma compra que COMPRAR AGORA leva ao checkout", async () => {
  // O checkout cota orderLines do carrinho; depois de COMPRAR AGORA num carrinho vazio, ele
  // tem só esta linha nesta quantidade. Mesmo corpo de /api/frete, mesmo valor em centavos.
  const bodies = [];
  globalThis.fetch = async (_url, init) => {
    bodies.push(init.body);
    return new Response(JSON.stringify({ services: [PAC] }), { status: 200 });
  };
  const ceps = ["01310930", "69005040", "90010150", "74230010"];
  const choices = [
    ...[1, 3, 6, 10].map((qty) => ({ line: sealedToCartLine(BOOSTER, BOOSTER.stockLeft), qty })),
    ...[1, 2].map((qty) => ({ line: kitToCartLine(BOOSTER, KIT6, BOOSTER.stockLeft), qty })),
  ];
  for (const cep of ceps) {
    for (const { line, qty } of choices) {
      bodies.length = 0;
      await quoteShipping(cep, productQuoteLines(line, qty), "pix");
      await quoteShipping(cep, orderLines([{ ...line, qty }]), "pix");
      assert.equal(bodies[0], bodies[1]);
      assert.deepEqual(JSON.parse(bodies[0]), {
        cep,
        lines: [{ sku: line.sku, qty, unitCents: line.price, cardCents: line.cardPrice }],
        paymentMethod: "pix",
      });
    }
  }
  assert.equal(choices[4].line.sku, KIT6.sku, "o kit cota pelo SKU do kit");
});

test("as opções na ordem do checkout, sem juntar, retirada por último", () => {
  const q = productQuote([PICKUP, SEDEX, JOIN, PAC, JADLOG]);
  assert.deepEqual(q.carriers, [JADLOG, PAC, SEDEX]);
  assert.deepEqual(q.pickup, PICKUP);
  assert.deepEqual(productQuote([PAC]), { carriers: [PAC], pickup: null });
  assert.deepEqual(productQuote([PICKUP, JOIN]), { carriers: [], pickup: PICKUP });
  assert.match(panel, /serviceLabel\(s\.company, s\.name\)/);
  assert.doesNotMatch(panel, /JOIN_SERVICE_ID|Junto com outro pedido/);
});

test("frete grátis acima do mínimo e pago abaixo: a página mostra o que o servidor cotou", () => {
  // A regra é do servidor. A página não calcula grátis: só lê priceBRL 0.
  const below = productQuote([PAC, SEDEX]);
  assert.equal(below.carriers[0].priceBRL, 24.9);
  const free = { ...PAC, priceBRL: 0, quotedBRL: 24.9 };
  const above = productQuote([SEDEX, free]);
  assert.equal(above.carriers[0], free);
  assert.match(panel, /const free = s\.priceBRL === 0;/);
  assert.match(panel, /"frete grátis nesta compra"/);
  assert.doesNotMatch(panel, /freeShippingMin|FREE_SHIPPING|300/);
});

test("mudou CEP, quantidade ou kit: a chave muda e o valor velho não serve", () => {
  const unit = sealedToCartLine(BOOSTER, 40);
  const kit = kitToCartLine(BOOSTER, KIT6, 40);
  const keys = new Set([
    productQuoteKey("01310930", unit, 1),
    productQuoteKey("01310930", unit, 2),
    productQuoteKey("69005040", unit, 1),
    productQuoteKey("01310930", kit, 1),
  ]);
  assert.equal(keys.size, 4);
  // A tela só mostra um resultado da chave atual, já no render, e descarta resposta velha.
  assert.match(panel, /const current = hasCEP && result\?\.key === key \? result : null;/);
  assert.match(panel, /if \(mine !== seq\.current\) \{\s*return;/);
  assert.match(panel, /seq\.current\+\+;/);
  assert.equal(QUOTE_WAIT_MS, 400);
  assert.match(panel, /window\.setTimeout\([\s\S]*QUOTE_WAIT_MS\)/);
  assert.match(panel, /window\.clearTimeout\(wait\)/);
});

test("aviso de outros itens: só quando o checkout vai cotar outra coisa", () => {
  const unit = sealedToCartLine(BOOSTER, 40);
  const kit = kitToCartLine(BOOSTER, KIT6, 40);
  assert.equal(cartQuotesOther([], unit, 1), false);
  assert.equal(cartQuotesOther([{ ...unit, qty: 1 }], unit, 3), false, "COMPRAR AGORA fica com 3");
  assert.equal(cartQuotesOther([{ ...unit, qty: 5 }], unit, 3), true, "o carrinho já tem mais");
  assert.equal(cartQuotesOther([{ ...kit, qty: 1 }], unit, 1), true, "o kit é outra linha");
  assert.equal(cartQuotesOther([{ ...unit, qty: 1 }, { sku: "outro", qty: 1 }], unit, 1), true);
  assert.match(panel, /Este frete é só deste produto\. O da compra toda aparece no checkout\./);
});

test("evento próprio, sem CEP, fora do funil e do Pixel", () => {
  const ok = productQuoteEvent("ok", [PAC, SEDEX]);
  trackProductShippingQuote(ok.status, ok);
  const empty = productQuoteEvent("empty", []);
  trackProductShippingQuote(empty.status, empty);
  const err = productQuoteEvent("error", [PAC]);
  trackProductShippingQuote(err.status, err);
  const events = window.dataLayer.filter((e) => e[0] === "event");
  assert.deepEqual(
    events.map((e) => [e[1], e[2]]),
    [
      ["product_shipping_quote", { quote_status: "ok", currency: "BRL", value: 24.9, shipping_options: 2, free_shipping: false }],
      ["product_shipping_quote", { quote_status: "empty", currency: "BRL", value: 0, shipping_options: 0, free_shipping: false }],
      ["product_shipping_quote", { quote_status: "error", currency: "BRL", value: 0, shipping_options: 0, free_shipping: false }],
    ],
  );
  assert.doesNotMatch(JSON.stringify(window.dataLayer), /01310|cep/i);
  const analytics = read("lib/analytics.ts");
  const pixel = analytics.match(/PIXEL_EVENTS[^=]*=\s*\{[\s\S]*?\};/)?.[0] ?? "";
  assert.ok(pixel, "lista do Pixel achada");
  assert.doesNotMatch(pixel, /product_shipping_quote/);
  for (const f of [/begin_checkout|trackBeginCheckout/, /add_shipping_info|trackAddShippingInfo/, /trackShippingQuote\(/, /InitiateCheckout/]) {
    assert.doesNotMatch(panel, f);
  }
  // Uma vez por cotação que terminou: só nas respostas, nunca no render.
  assert.equal(panel.match(/trackProductShippingQuote\(/g).length, 2);
});

test("o CEP não vai para o WhatsApp, o carrinho nem o endereço da página", () => {
  const wa = panel.match(/whatsappURL\(([^)]*)\)/)[1];
  assert.doesNotMatch(wa, /\$\{[^}]*cep/i);
  assert.doesNotMatch(panel, /router|searchParams|history\.|localStorage/);
  assert.doesNotMatch(panel, /\badd\(|\bensure\(/);
  // O CEP segue só para o checkout, pela mesma chave da sessão que ele já lê.
  assert.match(panel, /rememberCEP\(d\)/);
  assert.match(panel, /rememberedCEP\(\)/);
});

test("fechada ao entrar, nada cotado fechado; abre no toque", () => {
  assert.match(panel, /useState\(false\)/);
  assert.match(panel, /if \(!open \|\| !hasCEP \|\| result\?\.key === key\) \{\s*return;/);
  assert.match(panel, /\{open && \(/);
  assert.match(panel, /aria-expanded=\{open\}/);
  assert.match(panel, /aria-controls=\{panelID\}/);
  assert.match(panel, /Ver frete e prazo/);
  assert.match(panel, /mt-2\.5 flex min-h-\[44px\] w-full items-center gap-2 text-left text-\[15px\] text-brand-soft/);
  // Sem CEP, foco no próprio toque; com CEP lembrado, sem foco.
  assert.match(panel, /flushSync\(\(\) => setOpen\(true\)\);\s*if \(!digits\(cep\)\) \{\s*input\.current\?\.focus\(\);/);
  // Sem animação e sem grátis nem valor na linha.
  assert.doesNotMatch(panel, /transition|animate-(?!blink)/);
  const row = panel.slice(panel.indexOf("<button\n        type=\"button\"\n        onClick={toggle}"), panel.indexOf("</button>"));
  assert.doesNotMatch(row, /grátis|GRATIS|R\$/i);
});

test("estados: sem CEP, calculando, sem frete, falha e estoque", () => {
  assert.match(panel, /Digite para ver o preço e o prazo do frete\./);
  assert.match(panel, /CALCULANDO FRETE\.\.\./);
  assert.match(panel, /Não achamos frete para o CEP/);
  assert.match(panel, /isCityCEP\(cepDigits\) \? `Parece ser o CEP geral da cidade\. \$\{USE_STREET_CEP\}` : CHECK_CEP/);
  assert.match(panel, /retire na loja em Goiânia ou fale com a gente\./);
  assert.match(panel, /Não conseguimos cotar o frete agora\./);
  assert.match(panel, /TENTAR DE NOVO/);
  assert.match(panel, /`Só temos \$\{available\}\.`/);
  assert.match(panel, /role="status"/);
  assert.match(panel, /Retirar em Goiânia-GO/);
  assert.match(panel, /mayMissChristmas\(s\.deliveryDays, \[line\]\) \? CHRISTMAS_NOTE/);
  assert.match(panel, /preorderLine\(/);
  // Nada de 3 boosters nem "Leve 3".
  assert.doesNotMatch(panel, /Leve 3|3 boosters/i);
});

test("na página: logo depois do COMPRAR AGORA, só no selado à venda, com a linha do carrinho", () => {
  const buy = page.indexOf("COMPRAR AGORA\n              </button>");
  const quote = page.indexOf("<ShippingQuote");
  assert.ok(buy > 0 && quote > buy, "depois do COMPRAR AGORA");
  const between = page.slice(buy, quote);
  assert.doesNotMatch(between, /<div|max-lg:order-1/, "irmão no mesmo bloco");
  // O bloco dos botões só existe fora do esgotado.
  const sold = page.indexOf("{item.soldOut ? (\n            <SoldOutBox");
  const selling = page.indexOf(") : (", sold);
  assert.ok(sold > 0 && selling > sold && selling < buy, "fora do ramo do esgotado");
  assert.match(
    page,
    /\{sealed && \(\s*<ShippingQuote\s*line=\{kit \? kitToCartLine\(item, kit, item\.stockLeft\) : sealedToCartLine\(item, item\.stockLeft\)\}\s*qty=\{qty\}\s*kit=\{!!kit\}\s*cart=\{lines\}\s*preorder=\{preorder\}/,
  );
});
