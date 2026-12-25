import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// G940: a rota /api/frete repassa X-Collecta-Teste ao servidor, para a cotação de teste
// do QA sair das contas de recusa de CEP. O corpo, a cotação e a resposta seguem iguais.
// O teste troca a sessão e o servidor por dublês e olha o que sai da rota.
process.env.STOREFRONT_API = "http://servidor.teste";
process.env.STOREFRONT_TOKEN = "teste";

const SESSAO = `data:text/javascript,${encodeURIComponent(
  "export async function sessionUser() { return null; }",
)}`;
registerHooks({
  resolve(spec, ctx, next) {
    return spec === "@/lib/session" ? { url: SESSAO, shortCircuit: true } : next(spec, ctx);
  },
});

const COTACAO = { services: [{ serviceID: 1, name: "PAC", priceBRL: 23.5, days: 6 }], carriersFailed: false };
let chamadas = [];
globalThis.fetch = async (url, init = {}) => {
  chamadas.push({ url: String(url), headers: new Headers(init.headers), body: init.body });
  return Response.json(COTACAO);
};
test.beforeEach(() => {
  chamadas = [];
});

const frete = await import("../app/api/frete/route.ts");
const CORPO = { cep: "01310100", lines: [{ sku: "a", qty: 1 }], paymentMethod: "pix" };
const post = (headers = {}) =>
  new Request("http://site.teste/api/frete", { method: "POST", headers, body: JSON.stringify(CORPO) });

async function cotar(headers) {
  const res = await frete.POST(post(headers));
  assert.equal(chamadas.length, 1);
  return { res, chamada: chamadas[0], texto: await res.text() };
}

test("com X-Collecta-Teste, o servidor recebe o cabeçalho com valor 1", async () => {
  const { chamada } = await cotar({ "X-Collecta-Teste": "qa-g940" });
  assert.equal(chamada.url, "http://servidor.teste/api/shipping/quote");
  assert.equal(chamada.headers.get("X-Collecta-Teste"), "1");
  // O token e o tipo do corpo continuam indo.
  assert.equal(chamada.headers.get("X-Storefront-Token"), "teste");
  assert.equal(chamada.headers.get("Content-Type"), "application/json");
});

test("sem o cabeçalho, ou com ele vazio, nada de teste vai ao servidor", async () => {
  for (const headers of [{}, { "X-Collecta-Teste": "" }, { "X-Collecta-Teste": "   " }]) {
    chamadas = [];
    const { chamada } = await cotar(headers);
    assert.equal(chamada.headers.has("X-Collecta-Teste"), false, JSON.stringify(headers));
  }
});

test("a cotação e a resposta são iguais com e sem o cabeçalho", async () => {
  const cliente = await cotar({});
  chamadas = [];
  const qa = await cotar({ "x-collecta-teste": "1" });
  assert.equal(qa.chamada.body, cliente.chamada.body);
  assert.equal(JSON.parse(qa.chamada.body).cep, "01310100");
  assert.equal(qa.res.status, cliente.res.status);
  assert.equal(qa.res.status, 200);
  assert.equal(qa.texto, cliente.texto);
  assert.deepEqual(JSON.parse(qa.texto), COTACAO);
  assert.equal(qa.res.headers.get("Cache-Control"), "no-store");
  assert.equal(qa.res.headers.has("X-Collecta-Teste"), false);
});
