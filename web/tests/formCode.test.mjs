import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { formCode, WRITE_ENTERED, WRITE_UNKNOWN } = await vite.ssrLoadModule("/src/formCode.ts");
const { ApiError, errorMessage, networkError } = await vite.ssrLoadModule("/src/errors.ts");
const api = await vite.ssrLoadModule("/src/api.ts");
const { default: WriteError } = await vite.ssrLoadModule("/src/components/WriteError.tsx");

const sale = "venda de 1";
const maker = () => {
  let n = 0;
  return () => `codigo-${(n += 1)}`;
};

// O guarda do servidor: um código grava uma vez; "lose" grava e perde a resposta.
function guard() {
  const entered = new Map();
  const sent = [];
  let next = null;
  return {
    sent,
    entered,
    then: (mode) => (next = mode),
    post: async (headers) => {
      const [code, attempt] = [headers["X-Write-Code"], headers["X-Write-Attempt"]];
      sent.push([code, attempt]);
      const mode = next;
      next = null;
      if (mode instanceof Error) throw mode;
      if (!entered.has(code)) entered.set(code, { id: entered.size + 1 });
      if (mode === "lose") throw networkError(true);
      return entered.get(code);
    },
  };
}

test("resposta perdida: tentar de novo com os mesmos dados leva o mesmo código e grava uma vez", async () => {
  const server = guard();
  const form = formCode(maker());
  server.then("lose");
  await assert.rejects(form.send(sale, server.post), {
    message: "A conexão caiu. Toque no botão de novo: se já tiver entrado, não grava outra vez.",
  });
  assert.equal(form.unknown(), false);
  assert.deepEqual(await form.send(sale, server.post), { id: 1 });
  assert.deepEqual(server.sent, [["codigo-1", "1"], ["codigo-1", "2"]]);
  assert.equal(server.entered.size, 1);
});

test("depois do sucesso, ou em outro formulário, dados iguais são outra gravação", async () => {
  const server = guard();
  const newId = maker();
  const form = formCode(newId);
  await form.send(sale, server.post);
  await form.send(sale, server.post);
  await formCode(newId).send(sale, server.post);
  assert.equal(server.entered.size, 3);
});

test("dado mudado depois de resposta perdida: avisa uma vez, e o toque seguinte vai com outro código", async () => {
  const server = guard();
  const form = formCode(maker());
  server.then("lose");
  await assert.rejects(form.send(sale, server.post));
  await assert.rejects(form.send("venda de 2", server.post), /pode ter entrado\. Confira a lista antes/);
  assert.equal(server.sent.length, 1, "o aviso não envia nada");
  await form.send("venda de 2", server.post);
  assert.deepEqual(server.sent[1], ["codigo-2", "1"]);
});

test("avisou da mudança e a pessoa voltou aos dados antigos: continua o código antigo", async () => {
  const server = guard();
  const form = formCode(maker());
  server.then("lose");
  await assert.rejects(form.send(sale, server.post));
  await assert.rejects(form.send("venda de 2", server.post), /pode ter entrado/);
  await form.send(sale, server.post);
  assert.equal(server.entered.size, 1);
});

test("recusa clara: corrigir e tentar não pede conferência", async () => {
  const server = guard();
  const form = formCode(maker());
  server.then(new ApiError(400, "Preencha o valor."));
  await assert.rejects(form.send(sale, server.post), { message: "Preencha o valor." });
  await form.send("venda corrigida", server.post);
  assert.deepEqual(server.sent[1], ["codigo-2", "1"]);
});

test("o servidor não sabe se entrou: só sai código novo depois de a pessoa conferir a lista", async () => {
  for (const err of [new ApiError(409, WRITE_UNKNOWN), new ApiError(500, errorMessage(500, "", true))]) {
    const server = guard();
    const form = formCode(maker());
    server.then(err);
    await assert.rejects(form.send(sale, server.post), { message: err.message });
    assert.equal(form.unknown(), true);
    server.then(new ApiError(409, WRITE_UNKNOWN));
    await assert.rejects(form.send(sale, server.post), { message: WRITE_UNKNOWN });
    assert.deepEqual(server.sent, [["codigo-1", "1"], ["codigo-1", "2"]]);
    form.release();
    assert.equal(form.unknown(), false);
    await form.send(sale, server.post);
    assert.deepEqual(server.sent[2], ["codigo-2", "1"]);
  }
  const card = (onRelease) => renderToStaticMarkup(h(WriteError, { onRelease, children: WRITE_UNKNOWN }));
  assert.ok(card(() => {}).includes("Conferi a lista e não entrou"));
  assert.ok(!card().includes("Conferi"));
});

test("o servidor diz que já entrou: conta como sucesso, sem resposta para ler", async () => {
  const server = guard();
  const form = formCode(maker());
  server.then(new ApiError(409, WRITE_ENTERED));
  assert.equal(await form.send(sale, server.post), null);
  await form.send(sale, server.post);
  assert.equal(server.sent[1][0], "codigo-2");
});

test("as frases são as do servidor, e sem gerador de código o envio segue como antes", async () => {
  const go = readFileSync(new URL("../../internal/api/write_guard.go", import.meta.url), "utf8");
  for (const text of [WRITE_ENTERED, WRITE_UNKNOWN]) {
    assert.ok(go.includes(`= "${text}"`), text);
  }
  const lost = networkError(true);
  await assert.rejects(formCode(null).send(sale, async (headers) => {
    assert.equal(headers, undefined);
    throw lost;
  }), lost);
});

test("venda, item, compra, abertura e despesa levam o código do formulário", async () => {
  const calls = [];
  globalThis.window = { location: { origin: "http://x" } };
  globalThis.fetch = async (url, init) => {
    calls.push([url.split("?")[0], new Headers(init.headers).get("X-Write-Code")]);
    return new Response("{}", { headers: { "Content-Type": "application/json" } });
  };
  const code = formCode(() => "meu");
  await api.sellTrade("t", { qty: 1 }, "onepiece", code);
  await api.createTrade({ name: "x" }, undefined, code);
  await api.addPurchaseItem("c", "onepiece", { name: "x" }, code);
  await api.createPurchase({ date: "2026-12-11" }, code);
  await api.openPack("t", { qty: 1 }, code);
  await api.createExpense({ description: "x" }, code);
  assert.deepEqual(calls.map((c) => c[1]), Array(6).fill("meu"));
  assert.deepEqual(calls.map((c) => c[0].replace(/^.*\/api/, "")), ["/trades/t/sell", "/trades", "/purchases/c/items", "/purchases", "/trades/t/open", "/expenses"]);
});
