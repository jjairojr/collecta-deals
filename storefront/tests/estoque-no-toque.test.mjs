import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G389: COMPRAR AGORA e ADICIONAR conferem só aquela carta antes de pôr no carrinho.
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => store.get(k) ?? null,
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
const { stockNow, TAP_CHECK_MS } = await import("../lib/stock-now.ts");
const { rememberCartOrder, forgetCartOrder } = await import("../lib/cart-order.ts");

const realFetch = globalThis.fetch;
let calls = [];
const answer = (fn) => {
  calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return fn(init);
  };
};
test.after(() => {
  globalThis.fetch = realFetch;
});

test("pergunta só aquela carta e devolve o que há agora", async () => {
  answer(() => Response.json({ stock: { "sku-a": 0 } }));
  assert.equal(await stockNow("sku-a"), 0);
  assert.deepEqual(calls, [{ url: "/api/carrinho/estoque", body: { lines: [{ sku: "sku-a", qty: 1 }] } }]);
  answer(() => Response.json({ stock: { "sku-a": 3 } }));
  assert.equal(await stockNow("sku-a", 2), 3);
  assert.deepEqual(calls[0].body.lines, [{ sku: "sku-a", qty: 2 }]);
});

test("falha, resposta estranha ou demora: null, e a tela segue como antes", async () => {
  answer(() => Response.json({ error: "estoque indisponível" }, { status: 503 }));
  assert.equal(await stockNow("sku-a"), null);
  answer(() => {
    throw new TypeError("Failed to fetch");
  });
  assert.equal(await stockNow("sku-a"), null);
  answer(() => Response.json({ stock: {} }));
  assert.equal(await stockNow("sku-a"), null);
  answer(() => Response.json({ stock: { "sku-a": -1 } }));
  assert.equal(await stockNow("sku-a"), null);
  answer(
    (init) =>
      new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason))),
  );
  const start = Date.now();
  assert.equal(await stockNow("sku-a"), null);
  assert.ok(Date.now() - start < TAP_CHECK_MS + 1000);
});

test("carta do pedido aberto do próprio cliente: não pergunta (o 0 seria dele mesmo)", async () => {
  rememberCartOrder("pedido-1", [{ sku: "sku-a", qty: 1 }]);
  answer(() => Response.json({ stock: { "sku-a": 0 } }));
  assert.equal(await stockNow("sku-a"), null);
  assert.equal(calls.length, 0);
  forgetCartOrder();
});

test("a página da carta e o + ADICIONAR das listas conferem antes de pôr no carrinho", () => {
  const ler = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  const carta = ler("components/product/SingleDetailView.tsx");
  assert.match(carta, /const left = await stockNow\(item\.sku, qty\);[\s\S]*?if \(left === 0\) \{\s+setGone\(true\);\s+router\.refresh\(\);/);
  // G924: o ADICIONAR da página e o da barra passam pelo mesmo addToCart.
  assert.match(carta, /const addToCart = async \(origin\?: string\) => \{\s+const \{ ok, left \} = await checkStock\(\);\s+if \(ok\) \{\s+addMain\(origin, left\);/);
  assert.match(carta, /ref=\{addButton\}\s+type="button"\s+onClick=\{\(\) => room > 0 && addToCart\(\)\}/);
  assert.match(carta, /stock: left \?\? stock,/);
  const card = ler("components/SingleCard.tsx");
  assert.match(card, /const left = await stockNow\(item\.sku\);\s+if \(left === 0\) \{\s+setState\("gone"\);\s+router\.refresh\(\);\s+return;/);
  assert.ok(card.indexOf("await stockNow(") < card.indexOf("add(left === null"));
  // Com o lote 119, o botão tem três estados: ESGOTADO vem antes de NO CARRINHO e de + ADICIONAR.
  assert.match(card, /\{gone \? \(\s*"ESGOTADO"\s*\) : inCart > 0 \? \(/);
});
