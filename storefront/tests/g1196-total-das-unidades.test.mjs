import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1196 (design.md, 15ª volta): o link do anúncio ?kit=6, sem kit à venda, põe 6 na quantidade,
// mas a página mostrava só R$ 54,90. Agora, com 2 ou mais unidades avulsas, aparece
// "6 unidades: R$ 329,40 no Pix" abaixo do preço. A conta é a mesma da linha do carrinho.
// Só exibição: nenhum preço muda.
const lines = await import("../lib/cart-lines.ts");
const { brl } = await import("../lib/format.ts");
const { kitFromSearch, kitLinkPick } = await import("../lib/stock.ts");

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "").replace(/\{\s*\}/g, "");
const view = code(read("components/product/SealedDetailView.tsx"));
const cart = code(read("components/cart/CartView.tsx"));

// O 30 JP do anúncio: R$ 54,90 no Pix, mais caro no cartão.
const jp = {
  slug: "pokemon-30th-booster-jp",
  sku: "PKM-30TH-JP",
  kind: "sealed",
  name: "Booster coleção de 30 Anos Japonês",
  set: "30th Celebration",
  meta: "M6a",
  price: 5490,
  cardPrice: 5790,
  stockLeft: 579,
  soldOut: false,
  kits: [],
};
const texto = (u) => (u ? `${u.qty} unidades: ${brl(u.total)} no Pix` : null);

test("?kit=6 sem kit à venda: 6 unidades e a linha R$ 329,40 no Pix", () => {
  const picked = kitLinkPick(kitFromSearch("?kit=6"), jp);
  assert.deepEqual(picked, { qty: 6 });
  assert.equal(texto(lines.unitsTotal(jp, jp.stockLeft, picked.qty)), "6 unidades: R$ 329,40 no Pix");
});

test("com 1 unidade a linha some; o + para 2 mostra R$ 109,80", () => {
  assert.equal(lines.unitsTotal(jp, jp.stockLeft, 1), null);
  assert.equal(lines.unitsTotal(jp, jp.stockLeft, 0), null);
  assert.equal(texto(lines.unitsTotal(jp, jp.stockLeft, 2)), "2 unidades: R$ 109,80 no Pix");
});

test("a conta é a da linha do carrinho, no Pix, não a do cartão", () => {
  for (const qty of [2, 6, 10, 99]) {
    const line = { ...lines.sealedToCartLine(jp, jp.stockLeft), qty };
    assert.equal(lines.unitsTotal(jp, jp.stockLeft, qty).total, lines.lineTotal(line), String(qty));
    assert.equal(lines.lineTotal(line), jp.price * qty);
  }
  assert.equal(lines.lineTotal({ price: 5490, qty: 6 }), 32940);
  // Sem conta nova: a página passa pela mesma linha e pela mesma função do carrinho.
  const lib = code(read("lib/cart-lines.ts"));
  const body = lib.slice(lib.indexOf("export function unitsTotal"), lib.indexOf("export function kitLabel"));
  assert.match(body, /return \{ qty, total: lineTotal\(\{ \.\.\.sealedToCartLine\(item, stock\), qty \}\) \};/);
  assert.doesNotMatch(body, /price/);
  // O carrinho mostra a linha pela mesma função.
  assert.match(cart, /\{brl\(lineTotal\(l\)\)\}/);
  assert.match(cart, /import \{ lineTotal \} from "@\/lib\/cart-lines";/);
  assert.doesNotMatch(cart, /brl\(l\.price \* l\.qty\)/);
});

test("a página: a linha abaixo do cartão, só sem kit, e o kit de verdade fica igual", () => {
  assert.match(view, /const units = kit \? null : unitsTotal\(item, item\.stockLeft, qty\);/);
  assert.match(
    view,
    /\{!kit && units && \(\s*<p className="mt-1 text-sm text-white">\s*\{units\.qty\} unidades: <strong>\{brl\(units\.total\)\}<\/strong> no Pix\s*<\/p>\s*\)\}\s*\{kit && \(\s*<p className="mt-2 text-sm text-muted">\s*Kit com \{kit\.units\} unidades: sai a/,
  );
  // Logo depois da linha do cartão.
  const card = view.indexOf("em até ${installments}x${SEM_JUROS} no cartão");
  const line = view.indexOf("{units.qty} unidades:");
  assert.ok(card > 0 && line > card, "abaixo do cartão");
  // Kit que existe como oferta: escolhe o kit (1), e a linha não aparece.
  const kit6 = { sku: "KIT-6", units: 6, price: 30000 };
  assert.deepEqual(kitLinkPick(6, { ...jp, kits: [kit6] }), { kitSKU: "KIT-6" });
  // O link do anúncio não muda: continua lendo ?kit da URL.
  assert.match(view, /kitLinkPick\(kitFromSearch\(window\.location\.search\), item\)/);
});
