import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// G1114-B, condições do CEO para a rota do pedido:
// (a) o código vindo do navegador é descartado;
// (b) a busca da lista de cupons usa só a sessão, tem prazo curto e, se falhar,
//     o pedido segue como hoje, sem códigos;
// e só o id que o pedido pede ganha código.
process.env.STOREFRONT_API = "http://servidor.teste";
process.env.STOREFRONT_TOKEN = "teste";
process.env.COLLECTA_API = "http://collecta.teste";

const SESSAO = `data:text/javascript,${encodeURIComponent(
  "export async function sessionUser() { return globalThis.__sessao ?? null; }",
)}`;
registerHooks({
  resolve(spec, ctx, next) {
    return spec === "@/lib/session" ? { url: SESSAO, shortCircuit: true } : next(spec, ctx);
  },
});

const cupom = (id, code, extra = {}) => ({
  id,
  code,
  kind: "REFERRED",
  valueCents: 1000,
  minOrderCents: 5000,
  unlockedAt: "2026-12-01T00:00:00.000Z",
  usedAt: null,
  referredUsername: null,
  ...extra,
});
const LISTA = [
  cupom("c1", "COD-C1"),
  cupom("c2", "COD-C2", { usedAt: "2026-12-10T00:00:00.000Z" }), // já usado
  cupom("c3", "COD-C3", { unlockedAt: null }), // ainda travado
  cupom("c4", "COD-C4"), // não pedido
];

let pedidos = [];
let buscas = [];
let collecta = () => Response.json({ result: { data: { json: { coupons: LISTA } } } });
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.startsWith("http://collecta.teste/")) {
    buscas.push({ url: u, auth: new Headers(init.headers).get("Authorization"), signal: init.signal });
    return collecta(init);
  }
  pedidos.push({ url: u, body: JSON.parse(init.body) });
  return Response.json({ id: "p1" });
};
const logado = () => (globalThis.__sessao = { token: "token-da-sessao", user: { id: "conta-da-sessao" } });
const post = (corpo) => new Request("http://site.teste/api/pedido", { method: "POST", body: JSON.stringify(corpo) });
test.beforeEach(() => {
  pedidos = [];
  buscas = [];
  collecta = () => Response.json({ result: { data: { json: { coupons: LISTA } } } });
  logado();
});

const route = await import("../app/api/pedido/route.ts");
const { COUPON_CODES_TIMEOUT_MS } = await import("../lib/coupon-codes.ts");

test("código forjado pelo navegador é ignorado; vale só o da lista da sessão", async () => {
  await route.POST(
    post({ couponIds: ["c1"], couponCodes: { c1: "FORJADO", c9: "DE-OUTRA-PESSOA" }, collectaUserId: "outra-conta" }),
  );
  assert.equal(pedidos.length, 1);
  assert.deepEqual(pedidos[0].body.couponCodes, { c1: "COD-C1" });
  assert.equal(pedidos[0].body.collectaUserId, "conta-da-sessao");
});

test("a busca usa só o token da sessão e leva prazo", async () => {
  await route.POST(post({ couponIds: ["c1"] }));
  assert.equal(buscas.length, 1);
  assert.equal(buscas[0].url, "http://collecta.teste/trpc/referral.me");
  assert.equal(buscas[0].auth, "Bearer token-da-sessao");
  assert.ok(buscas[0].signal instanceof AbortSignal, "a busca precisa de prazo");
  assert.equal(COUPON_CODES_TIMEOUT_MS, 1500);
});

test("só o id pedido, liberado e não usado ganha código", async () => {
  await route.POST(post({ couponIds: ["c1", "c2", "c3", "c-que-nao-existe"] }));
  assert.deepEqual(pedidos[0].body.couponCodes, { c1: "COD-C1" });
  assert.deepEqual(pedidos[0].body.couponIds, ["c1", "c2", "c3", "c-que-nao-existe"]);
});

test("pedido sem cupom não chama a lista e vai igual a hoje", async () => {
  await route.POST(post({ couponIds: [], couponCodes: { c1: "FORJADO" } }));
  assert.equal(buscas.length, 0);
  assert.equal(pedidos.length, 1);
  assert.equal("couponCodes" in pedidos[0].body, false);
});

test("sem login e com cupom: 401, sem busca e sem pedido", async () => {
  globalThis.__sessao = null;
  const res = await route.POST(post({ couponIds: ["c1"], couponCodes: { c1: "FORJADO" } }));
  assert.equal(res.status, 401);
  assert.equal(buscas.length, 0);
  assert.equal(pedidos.length, 0);
});

const falhas = {
  "rede fora": () => {
    throw new TypeError("fetch failed");
  },
  "erro do collecta-app": () =>
    Response.json({ error: { json: { message: "UNAUTHORIZED", data: { httpStatus: 401 } } } }, { status: 401 }),
  "corpo ilegível": () => new Response("<html>502</html>", { status: 502 }),
  "lista sem cupons": () => Response.json({ result: { data: { json: {} } } }),
};
for (const [nome, falha] of Object.entries(falhas)) {
  test(`busca que falha (${nome}): o pedido segue igual, sem códigos`, async () => {
    collecta = falha;
    const res = await route.POST(post({ couponIds: ["c1"], couponCodes: { c1: "FORJADO" } }));
    assert.equal(res.status, 200);
    assert.equal(pedidos.length, 1);
    assert.equal("couponCodes" in pedidos[0].body, false);
    assert.deepEqual(pedidos[0].body.couponIds, ["c1"]);
  });
}

test("busca que não responde: para no prazo e o pedido segue sem códigos", async () => {
  collecta = (init) =>
    new Promise((_, reject) => {
      init.signal.addEventListener("abort", () => reject(init.signal.reason));
    });
  const inicio = Date.now();
  const res = await route.POST(post({ couponIds: ["c1"] }));
  const levou = Date.now() - inicio;
  assert.equal(res.status, 200);
  assert.equal(pedidos.length, 1);
  assert.equal("couponCodes" in pedidos[0].body, false);
  assert.ok(levou >= COUPON_CODES_TIMEOUT_MS - 50, `parou cedo demais: ${levou} ms`);
  assert.ok(levou < COUPON_CODES_TIMEOUT_MS + 1000, `segurou o pedido: ${levou} ms`);
});

test("o corpo do pedido com códigos é o de hoje mais couponCodes", async () => {
  const corpo = { couponIds: ["c1"], lines: [{ sku: "x", qty: 1 }], paymentMethod: "pix" };
  await route.POST(post(corpo));
  const comCodigos = pedidos[0].body;
  collecta = () => new Response("fora", { status: 502 });
  await route.POST(post(corpo));
  const semCodigos = pedidos[1].body;
  const { couponCodes, ...resto } = comCodigos;
  assert.deepEqual(couponCodes, { c1: "COD-C1" });
  assert.deepEqual(resto, semCodigos);
});
