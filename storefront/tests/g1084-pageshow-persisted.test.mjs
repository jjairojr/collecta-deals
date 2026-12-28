import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// G1084: o carrinho confere o estoque na montagem e de novo só quando a página volta
// da memória do navegador (pageshow com persisted). O pageshow do carregamento comum
// não dispara outra consulta. Carrinho e estoque inventados; sem rede e sem React.

const stub = (body) => ({ url: `data:text/javascript,${encodeURIComponent(body)}`, shortCircuit: true });
const STUBS = {
  react: stub(
    "const g=globalThis.__g1084;export const useRef=(v)=>({current:v});export const useEffect=(fn)=>{g.cleanup=fn()||(()=>{});};",
  ),
  "@/lib/cart": stub("export const useCart=()=>globalThis.__g1084.cart;"),
  "@/lib/cart-add": stub("export const stockNotice=()=>'';export const priceChanges=()=>({});export const priceNotice=()=>null;"),
  "@/lib/cart-order": stub("export const dropOwnShortage=()=>{};"),
  "@/lib/stock-now": stub(
    "export const fetchCartNow=(items)=>globalThis.__g1084.fetchStock(items).then((stock)=>stock&&{stock,prices:{}});",
  ),
};

registerHooks({
  resolve(spec, ctx, next) {
    if (ctx.parentURL?.endsWith("/lib/cart-stock.ts") && STUBS[spec]) {
      return STUBS[spec];
    }
    return next(spec, ctx);
  },
});

const g = (globalThis.__g1084 = {});
globalThis.window = new EventTarget();
globalThis.document = Object.assign(new EventTarget(), { visibilityState: "visible" });
const { useStockCheck } = await import("../lib/cart-stock.ts");

const STOCK = { "OP01-120": 4 };
const tick = () => new Promise((r) => setImmediate(r));

// Monta o hook com 1 item. Cada consulta fica pendente até `answer()`.
function mount() {
  const asked = [];
  const pending = [];
  g.cart = { lines: [{ sku: "OP01-120", qty: 1 }], soldOut: [], cap: () => {}, reprice: () => {} };
  g.fetchStock = (items) => {
    asked.push(items);
    return new Promise((r) => pending.push(r));
  };
  useStockCheck({ onCut: () => {} });
  const answer = async () => {
    pending.splice(0).forEach((r) => r(STOCK));
    await tick();
  };
  return { asked, answer };
}

const pageshow = (persisted) => {
  const event = new Event("pageshow");
  if (persisted !== undefined) {
    Object.defineProperty(event, "persisted", { value: persisted });
  }
  window.dispatchEvent(event);
};

test("G1084.1: pageshow do carregamento comum, depois da resposta, não consulta de novo", async () => {
  const { asked, answer } = mount();
  assert.equal(asked.length, 1, "consulta da montagem");
  await answer();
  pageshow(false);
  await tick();
  assert.equal(asked.length, 1, "pageshow com persisted=false");
  pageshow();
  await tick();
  assert.equal(asked.length, 1, "pageshow sem persisted");
  g.cleanup();
});

test("G1084.2: pageshow com persisted (volta da memória) confere de novo", async () => {
  const { asked, answer } = mount();
  await answer();
  pageshow(true);
  await tick();
  assert.equal(asked.length, 2);
  assert.deepEqual(asked[1], [{ sku: "OP01-120", qty: 1 }]);
  // Com a consulta ainda no ar, outro pageshow persisted não abre uma terceira.
  pageshow(true);
  await tick();
  assert.equal(asked.length, 2);
  await answer();
  g.cleanup();
});

test("G1084.3: a volta para a aba continua conferindo", async () => {
  const { asked, answer } = mount();
  await answer();
  document.dispatchEvent(new Event("visibilitychange"));
  await tick();
  assert.equal(asked.length, 2, "visibilitychange visível");
  await answer();
  document.visibilityState = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  pageshow(true);
  await tick();
  assert.equal(asked.length, 2, "aba escondida não consulta");
  document.visibilityState = "visible";
  g.cleanup();
});

test("G1084.4: depois de desmontar, nenhum evento consulta", async () => {
  const { asked, answer } = mount();
  await answer();
  g.cleanup();
  pageshow(true);
  document.dispatchEvent(new Event("visibilitychange"));
  await tick();
  assert.equal(asked.length, 1);
});
