import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G565, reprovado na 2e2af79f: o GET /api/pedido/{id} com a borda em 502/503 fazia
// 1 tentativa e travava. Causa: sem signal, o fetch do Next junta GETs iguais e
// devolve cópias (tee) da mesma resposta; cancelar o corpo de uma cópia só termina
// quando a outra cancela, e a espera entre tentativas ficava presa. Agora cada
// tentativa do GET leva um prazo (AbortSignal) dentro de LIMITE_MS, e o cancelamento
// do corpo não é esperado.
const { LIMITE_MS, ESPERAS_MS, comRepeticao, checkoutFetch } = await import("../lib/backend.ts");

const realFetch = globalThis.fetch;
test.after(() => {
  globalThis.fetch = realFetch;
});
process.env.STOREFRONT_API = "http://servidor.teste";
process.env.STOREFRONT_TOKEN = "t";

/** Resposta como o fetch do Next devolve um GET juntado: um lado do tee, o outro guardado. */
const guardadas = [];
const copiaDoNext = (status) => {
  const original = new Response(`<html>${status}</html>`, { status, headers: { "Content-Type": "text/html" } });
  const [devolvida, guardada] = original.body.tee();
  guardadas.push(guardada);
  return new Response(devolvida, { status, headers: original.headers });
};

const ID = "0123456789abcdef";
// Um pedido por status, para o servidor de mentira saber o que responder.
const PEDIDOS = { "0123456789abcdef": 502, fedcba9876543210: 503 };
const CASOS = Object.keys(PEDIDOS).flatMap((id) => [`/api/orders/${id}`, `/api/orders/${id}?payment_id=123456`]);

test("GET do pedido pelo checkoutFetch, 502 e 503, com e sem payment_id: 3 tentativas, cada uma com prazo, e termina", async () => {
  const chamadas = [];
  globalThis.fetch = async (url, init) => {
    chamadas.push({ url, init });
    const id = new URL(url).pathname.split("/").pop();
    return copiaDoNext(PEDIDOS[id]);
  };
  const inicio = Date.now();
  const respostas = await Promise.all(CASOS.map((p) => checkoutFetch(p, {}, "leitura-do-pedido")));
  const levou = Date.now() - inicio;
  CASOS.forEach((p, i) => {
    const id = p.split("/").pop().split("?")[0];
    assert.equal(respostas[i].status, PEDIDOS[id], p);
    assert.equal(respostas[i].headers.get("Cache-Control"), "no-store", p);
    const minhas = chamadas.filter((c) => c.url === `http://servidor.teste${p}`);
    assert.equal(minhas.length, 3, p);
    const sinais = minhas.map((c) => c.init.signal);
    for (const s of sinais) {
      assert.ok(s instanceof AbortSignal, `${p}: cada tentativa leva um prazo`);
    }
    assert.equal(new Set(sinais).size, 3, `${p}: um prazo por tentativa`);
    assert.equal(minhas[0].init.headers.get("X-Storefront-Token"), "t");
  });
  assert.ok(levou >= 4900 && levou <= LIMITE_MS + 500, `levou ${levou} ms`);
});

for (const status of [502, 503]) {
  test(`GET do pedido: ${status} sempre devolve ${status} à tela depois das 3 tentativas, sem travar`, async () => {
    let n = 0;
    globalThis.fetch = async () => {
      n++;
      return copiaDoNext(status);
    };
    const esperas = [];
    // Mesma conta do checkoutFetch, sem as esperas de verdade.
    const res = await comRepeticao(
      "leitura-do-pedido",
      "GET",
      `/api/orders/${ID}`,
      () => globalThis.fetch(`http://servidor.teste/api/orders/${ID}`),
      ESPERAS_MS,
      LIMITE_MS,
      async (ms) => {
        esperas.push(ms);
      },
    );
    assert.equal(res.status, status);
    assert.equal(n, 3);
    assert.deepEqual(esperas, [2000, 3000]);
  });
}

test("GET do pedido que não responde: o prazo corta e a tela recebe 502 dentro de ~6,5 s", async () => {
  let n = 0;
  globalThis.fetch = (url, init) => {
    n++;
    return new Promise((_, falha) => {
      init.signal.addEventListener("abort", () => falha(init.signal.reason));
    });
  };
  const inicio = Date.now();
  const res = await checkoutFetch(`/api/orders/${ID}`, {}, "leitura-do-pedido");
  const levou = Date.now() - inicio;
  assert.equal(res.status, 502);
  assert.deepEqual(await res.json(), { error: "backend indisponível" });
  assert.equal(n, 1, "o prazo da 1ª já é o que sobra do teto");
  assert.ok(levou >= LIMITE_MS - 100 && levou <= LIMITE_MS + 500, `levou ${levou} ms`);
});

test("o prazo de cada tentativa é o que sobra do teto", async () => {
  let relogio = 0;
  const prazos = [];
  await comRepeticao(
    "leitura-do-pedido",
    "GET",
    `/api/orders/${ID}`,
    async (prazoMs) => {
      prazos.push(prazoMs);
      relogio += 100;
      return new Response("x", { status: 502 });
    },
    ESPERAS_MS,
    LIMITE_MS,
    async (ms) => {
      relogio += ms;
    },
    () => relogio,
  );
  assert.deepEqual(prazos, [6500, 4400, 1300]);
});

test("rotas que vão uma vez só não ganham prazo nem repetem", async () => {
  const chamadas = [];
  globalThis.fetch = async (url, init) => {
    chamadas.push({ url, init });
    return Response.json({ ok: true }, { status: 503 });
  };
  const casos = [
    ["/api/orders", { method: "POST", body: "{}" }, undefined],
    [`/api/orders/${ID}/card`, { method: "POST", body: "{}" }, undefined],
    [`/api/orders/${ID}/card`, { method: "POST", body: "{}" }, "leitura-do-pedido"],
    ["/api/checkout-draft", { method: "POST", body: "{}" }, undefined],
    ["/api/promos/check", { method: "POST", body: "{}" }, undefined],
    ["/api/postsale/link/abc", {}, undefined],
    ["/api/orders?collectaUserId=x", {}, undefined],
    [`/api/orders/${ID}`, {}, undefined],
  ];
  for (const [path, init, repete] of casos) {
    chamadas.length = 0;
    const res = await checkoutFetch(path, init, repete);
    assert.equal(res.status, 503, path);
    assert.equal(chamadas.length, 1, path);
    assert.equal(chamadas[0].init.signal, undefined, path);
  }
});

test("frete e rascunho (POST da lista) repetem como antes, sem prazo novo", async () => {
  for (const [path, repete] of [
    ["/api/shipping/quote", "frete"],
    ["/api/checkout-draft/redeem", "leitura-do-rascunho"],
  ]) {
    const chamadas = [];
    globalThis.fetch = async (url, init) => {
      chamadas.push(init);
      return chamadas.length === 1 ? new Response("x", { status: 502 }) : Response.json({ ok: true });
    };
    const res = await checkoutFetch(path, { method: "POST", body: "{}" }, repete);
    assert.equal(res.status, 200, path);
    assert.equal(chamadas.length, 2, path);
    assert.ok(chamadas.every((i) => i.signal === undefined), path);
  }
});

test("a tela do pedido: a primeira abertura também tem prazo, maior que o teto do servidor", () => {
  const tela = readFileSync(new URL("../components/checkout/OrderStatusView.tsx", import.meta.url), "utf8");
  const answer = Number(tela.match(/const ANSWER_MS = (\d+);/)[1]);
  assert.match(tela, /const late = window\.setTimeout\(\(\) => giveUp\.abort\(\), ANSWER_MS\);/);
  assert.ok(LIMITE_MS < answer, "o 502 do servidor chega antes de a tela desistir da consulta");
});
