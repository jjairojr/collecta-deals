import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G834: na Promoção de Natal o servidor esconde o kit do booster JP (kitOnSale,
// internal/api/price_actions.go). Um link ?kit=6 abria com 1 unidade.
const { kitFromSearch, kitLinkPick } = await import("../lib/stock.ts");
const { MAX_LINE_QTY } = await import("../lib/cart-add.ts");

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

const kit6 = { sku: "KIT-6", units: 6, price: 30000 };
const kit10 = { sku: "KIT-10", units: 10, price: 48000 };
const booster = (over = {}) => ({ soldOut: false, stockLeft: 579, kits: [], ...over });

test("?kit=6 com o kit escondido abre com 6 unidades", () => {
  assert.deepEqual(kitLinkPick(kitFromSearch("?kit=6"), booster()), { qty: 6 });
  assert.deepEqual(kitLinkPick(kitFromSearch("?kit=10"), booster({ kits: undefined })), { qty: 10 });
  // Outro kit existe, mas não o pedido: as unidades, não o outro kit.
  assert.deepEqual(kitLinkPick(6, booster({ kits: [kit10] })), { qty: 6 });
});

test("?kit=N sem o kit: limitado pelo estoque e pelo limite por linha", () => {
  assert.deepEqual(kitLinkPick(6, booster({ stockLeft: 4 })), { qty: 4 });
  assert.deepEqual(kitLinkPick(999, booster({ stockLeft: 5000 })), { qty: MAX_LINE_QTY });
  // Com 1 ou nenhum em estoque, a página fica como é.
  assert.equal(kitLinkPick(6, booster({ stockLeft: 1 })), null);
  assert.equal(kitLinkPick(6, booster({ stockLeft: 0 })), null);
  assert.equal(kitLinkPick(6, booster({ soldOut: true })), null);
  // Sem ?kit, ou ?kit inválido: nada muda.
  assert.equal(kitLinkPick(kitFromSearch(""), booster()), null);
  assert.equal(kitLinkPick(kitFromSearch("?kit=abc"), booster()), null);
  assert.equal(kitLinkPick(1, booster()), null);
});

test("kit que existe: escolhe o kit, como antes (a partir de 25/12)", () => {
  assert.deepEqual(kitLinkPick(6, booster({ kits: [kit6, kit10] })), { kitSKU: "KIT-6" });
  assert.deepEqual(kitLinkPick(10, booster({ kits: [kit6, kit10] })), { kitSKU: "KIT-10" });
  // O kit existe, mas o estoque não fecha um: 1 unidade, como antes (não troca por avulsas).
  assert.equal(kitLinkPick(6, booster({ kits: [kit6], stockLeft: 5 })), null);
});

test("a página usa a mesma escolha e não mexe em preço", () => {
  const src = read("components/product/SealedDetailView.tsx");
  assert.match(src, /kitLinkPick\(kitFromSearch\(window\.location\.search\), item\)/);
  assert.match(src, /setQty\(picked\.qty\)/);
  const lib = read("lib/stock.ts");
  const body = lib.slice(lib.indexOf("export function kitLinkPick"));
  assert.doesNotMatch(body, /price/);
});
