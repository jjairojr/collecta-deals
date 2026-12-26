import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// Lote 258 B, condição do CEO: as rotas do site para a cotação, /api/storefront/cofre,
// /cofre/frete e /cofre/enviar apagam o collectaUserId que vem do navegador e usam só
// sessionUser(). O teste troca a sessão e o servidor por dublês e olha o que sai da rota.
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

let chamadas = [];
globalThis.fetch = async (url, init = {}) => {
  chamadas.push({ url: String(url), body: init.body ? JSON.parse(init.body) : undefined });
  return Response.json({ ok: true });
};
const logado = () => (globalThis.__sessao = { token: "t", user: { id: "conta-da-sessao" } });
const visitante = () => (globalThis.__sessao = null);
const post = (corpo) =>
  new Request("http://site.teste/x", { method: "POST", body: typeof corpo === "string" ? corpo : JSON.stringify(corpo) });
test.beforeEach(() => {
  chamadas = [];
});

const frete = await import("../app/api/frete/route.ts");
const cofre = await import("../app/api/cofre/route.ts");
const cofreFrete = await import("../app/api/cofre/frete/route.ts");
const cofreEnviar = await import("../app/api/cofre/enviar/route.ts");

test("cotação logada: o id do corpo é trocado pelo da sessão", async () => {
  logado();
  const res = await frete.POST(post({ cep: "01310100", lines: [], paymentMethod: "pix", collectaUserId: "outra-conta" }));
  assert.equal(res.status, 200);
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].url, "http://servidor.teste/api/shipping/quote");
  assert.equal(chamadas[0].body.collectaUserId, "conta-da-sessao");
  assert.equal(chamadas[0].body.cep, "01310100");
});

test("cotação sem login: o id do corpo é apagado e vai sem conta", async () => {
  visitante();
  await frete.POST(post({ cep: "01310100", lines: [], collectaUserId: "outra-conta" }));
  assert.equal(chamadas.length, 1);
  assert.equal("collectaUserId" in chamadas[0].body, false);
});

test("cotação com corpo que não é objeto: 400, sem chamar o servidor", async () => {
  logado();
  for (const corpo of ["nada", "[]", "null"]) {
    const res = await frete.POST(post(corpo));
    assert.equal(res.status, 400);
  }
  assert.equal(chamadas.length, 0);
});

test("GET do cofre: a conta é a da sessão; sem login, 401", async () => {
  logado();
  await cofre.GET();
  assert.equal(chamadas[0].url, "http://servidor.teste/api/storefront/cofre?collectaUserId=conta-da-sessao");
  visitante();
  const res = await cofre.GET();
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), { error: "login_obrigatorio" });
  assert.equal(chamadas.length, 1);
});

test("frete do cofre: só o CEP vem do corpo, a conta é a da sessão", async () => {
  logado();
  await cofreFrete.POST(post({ cep: "74000000", collectaUserId: "outra-conta", extra: 1 }));
  assert.equal(chamadas[0].url, "http://servidor.teste/api/storefront/cofre/frete");
  assert.deepEqual(chamadas[0].body, { collectaUserId: "conta-da-sessao", cep: "74000000" });
});

test("enviar o cofre: o id do corpo é trocado e a volta é a do site", async () => {
  logado();
  await cofreEnviar.POST(
    post({ collectaUserId: "outra-conta", orders: [1], backURLBase: "https://golpe.teste", shipping: { serviceID: -1, priceBRL: 0 } }),
  );
  assert.equal(chamadas[0].url, "http://servidor.teste/api/storefront/cofre/enviar");
  assert.equal(chamadas[0].body.collectaUserId, "conta-da-sessao");
  assert.deepEqual(chamadas[0].body.orders, [1]);
  assert.notEqual(chamadas[0].body.backURLBase, "https://golpe.teste");
});

test("frete e envio do cofre sem login: 401 login_obrigatorio, sem chamar o servidor", async () => {
  visitante();
  for (const rota of [cofreFrete, cofreEnviar]) {
    const res = await rota.POST(post({ collectaUserId: "outra-conta", cep: "74000000" }));
    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), { error: "login_obrigatorio" });
  }
  assert.equal(chamadas.length, 0);
});

// Achado do QA (lote-258.md): sem limite, a API de contas travada trava a cotação de quem está logado.
const { noLimite, LIMITE_CONTA_MS } = await import("../lib/cofre-sessao.ts");
const espera = (ms, valor) => new Promise((fim) => setTimeout(() => fim(valor), ms));

test("cotação logada com a conta travada: segue sem conta em 1,5 s, com o mesmo corpo de visitante", async () => {
  assert.equal(LIMITE_CONTA_MS, 1500);
  globalThis.__sessao = new Promise(() => {});
  const antes = Date.now();
  const res = await frete.POST(post({ cep: "01310100", lines: [], paymentMethod: "pix", collectaUserId: "outra-conta" }));
  const levou = Date.now() - antes;
  assert.equal(res.status, 200);
  assert.ok(levou >= 1400 && levou < 2500, `levou ${levou} ms`);
  assert.equal(chamadas.length, 1);
  assert.deepEqual(chamadas[0].body, { cep: "01310100", lines: [], paymentMethod: "pix" });
});

test("cotação logada com a conta lenta, mas dentro do limite: usa a conta da sessão", async () => {
  globalThis.__sessao = espera(50, { token: "t", user: { id: "conta-da-sessao" } });
  await frete.POST(post({ cep: "01310100", lines: [] }));
  assert.equal(chamadas[0].body.collectaUserId, "conta-da-sessao");
});

test("noLimite: valor a tempo passa; atraso e erro dão null", async () => {
  assert.equal(await noLimite(espera(5, "ok"), 200), "ok");
  assert.equal(await noLimite(espera(200, "tarde"), 20), null);
  assert.equal(await noLimite(Promise.reject(new Error("caiu")), 200), null);
  assert.equal(await noLimite(Promise.resolve(null), 200), null);
});
