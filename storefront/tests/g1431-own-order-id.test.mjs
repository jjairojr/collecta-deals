import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// G1431, parte do site: a cotação leva o id do último pedido deste navegador
// (`ownOrderId`, lib/cart-order.ts), para o servidor não descontar a reserva do próprio
// Pix aberto (servidor G1431 do Dash). Sem id válido guardado, o campo não vai. A rota
// /api/frete passa o campo como veio e segue trocando a conta pela da sessão.
process.env.STOREFRONT_API = "http://servidor.teste";
process.env.STOREFRONT_TOKEN = "teste";

const SESSAO = `data:text/javascript,${encodeURIComponent(
  "export async function sessionUser() { return globalThis.__sessao ?? null; }",
)}`;
registerHooks({
  resolve(spec, ctx, next) {
    return spec === "@/lib/session" ? { url: SESSAO, shortCircuit: true } : next(spec, ctx);
  },
});

function storage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
  };
}
globalThis.localStorage = storage();

let chamadas = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  chamadas.push({ url: String(url), body: init.body ? JSON.parse(init.body) : undefined });
  return Response.json({ services: [] });
};
test.after(() => {
  globalThis.fetch = realFetch;
});
test.beforeEach(() => {
  chamadas = [];
  localStorage.removeItem("collecta.cart-order");
});

const { quoteShipping } = await import("../lib/checkout.ts");
const { rememberCartOrder } = await import("../lib/cart-order.ts");
const frete = await import("../app/api/frete/route.ts");

const LINES = [{ sku: "a", qty: 1 }];
const ID = "0123456789abcdef";

test("com pedido guardado neste navegador, a cotação leva o ownOrderId", async () => {
  rememberCartOrder(ID, [{ sku: "a", qty: 1 }]);
  await quoteShipping("01310100", LINES, "pix");
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].url, "/api/frete");
  assert.deepEqual(chamadas[0].body, { cep: "01310100", lines: LINES, paymentMethod: "pix", ownOrderId: ID });
});

test("sem pedido guardado, ou com id que não é de pedido, o campo não vai", async () => {
  await quoteShipping("01310100", LINES, "card");
  assert.deepEqual(chamadas[0].body, { cep: "01310100", lines: LINES, paymentMethod: "card" });
  for (const id of ["xyz", "0123456789ABCDEF", "0123456789abcde", ""]) {
    localStorage.setItem("collecta.cart-order", JSON.stringify({ id, lines: [{ sku: "a", qty: 1 }], at: Date.now() }));
    await quoteShipping("01310100", LINES, "pix");
    assert.equal("ownOrderId" in chamadas.at(-1).body, false, id);
  }
  localStorage.setItem("collecta.cart-order", "{quebrado");
  await quoteShipping("01310100", LINES, "pix");
  assert.equal("ownOrderId" in chamadas.at(-1).body, false);
});

test("a rota /api/frete passa o ownOrderId e segue trocando a conta pela da sessão", async () => {
  const post = (corpo) => new Request("http://site.teste/api/frete", { method: "POST", body: JSON.stringify(corpo) });
  globalThis.__sessao = { token: "t", user: { id: "conta-da-sessao" } };
  await frete.POST(post({ cep: "01310100", lines: LINES, ownOrderId: ID, collectaUserId: "de-outro" }));
  assert.equal(chamadas.at(-1).body.ownOrderId, ID);
  assert.equal(chamadas.at(-1).body.collectaUserId, "conta-da-sessao");
  globalThis.__sessao = null;
  await frete.POST(post({ cep: "01310100", lines: LINES, ownOrderId: ID, collectaUserId: "de-outro" }));
  assert.equal(chamadas.at(-1).body.ownOrderId, ID);
  assert.equal("collectaUserId" in chamadas.at(-1).body, false);
});
