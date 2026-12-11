import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { formCode: pageFormCode, agedAdvice, CODE_LIFE_MS, Doubt, doubtAdvice, WRITE_ENTERED, WRITE_NOT_SAVED, WRITE_UNKNOWN } = await vite.ssrLoadModule("/src/formCode.ts");
const { ApiError, errorMessage, networkError } = await vite.ssrLoadModule("/src/errors.ts");
const api = await vite.ssrLoadModule("/src/api.ts");
const { default: WriteError } = await vite.ssrLoadModule("/src/components/WriteError.tsx");

const sale = "venda de 1";
// Cada teste tem a própria página: os envios em dúvida são dela, e não de um formulário só.
const formCode = (newId, tries = [], now) => pageFormCode(newId, tries, now);
const maker = () => {
  let n = 0;
  return () => `codigo-${(n += 1)}`;
};

// O guarda do servidor: um código grava uma vez; "lose" grava e perde a resposta. Com relógio,
// esquece o código no prazo do servidor, e o mesmo código volta como novo.
const DAY = 24 * 60 * 60 * 1000;
function guard(now = () => 0) {
  const entered = new Map();
  const at = new Map();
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
      if (!entered.has(code) || now() - at.get(code) >= DAY) {
        entered.set(entered.has(code) ? `${code} de novo` : code, { id: entered.size + 1 });
        at.set(code, now());
      }
      if (mode === "lose") throw networkError(true);
      return entered.get(code);
    },
  };
}

test("resposta perdida: tentar de novo com os mesmos dados leva o mesmo código e grava uma vez", async () => {
  const server = guard();
  const form = formCode(maker());
  server.then("lose");
  await assert.rejects(form.send(sale, server.post), { kind: "lost", message: "A conexão caiu." });
  assert.deepEqual(await form.send(sale, server.post), { id: 1 });
  assert.deepEqual(server.sent, [["codigo-1", "1"], ["codigo-1", "2"]]);
  assert.equal(server.entered.size, 1);
});

test("depois do sucesso, ou em outro formulário, dados iguais são outra gravação", async () => {
  const server = guard();
  const newId = maker();
  const page = [];
  const form = formCode(newId, page);
  await form.send(sale, server.post);
  await form.send(sale, server.post);
  await formCode(newId, page).send(sale, server.post);
  assert.equal(page.length, 0);
  assert.equal(server.entered.size, 3);
});

test("dado mudado depois de resposta perdida: avisa uma vez, e o toque seguinte vai com outro código", async () => {
  const server = guard();
  const form = formCode(maker());
  server.then("lose");
  await assert.rejects(form.send(sale, server.post));
  await assert.rejects(form.send("venda de 2", server.post), { kind: "changed", message: "A gravação anterior ficou sem resposta e pode ter entrado." });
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

test("não salvou nada: a tela mostra só a frase do servidor, e tentar de novo leva o mesmo código", async () => {
  const server = guard();
  const form = formCode(maker());
  const err = new ApiError(503, errorMessage(503, JSON.stringify({ message: WRITE_NOT_SAVED }), true));
  server.then(err);
  await assert.rejects(form.send(sale, server.post), (thrown) => thrown === err && !(thrown instanceof Doubt) && thrown.message === WRITE_NOT_SAVED);
  await form.send(sale, server.post);
  assert.deepEqual(server.sent, [["codigo-1", "1"], ["codigo-1", "2"]]);
  assert.equal(server.entered.size, 1);
});

test("o servidor não sabe se entrou: só sai código novo depois de a pessoa conferir a lista", async () => {
  for (const err of [new ApiError(409, WRITE_UNKNOWN), new ApiError(500, errorMessage(500, "", true))]) {
    const server = guard();
    const form = formCode(maker());
    server.then(err);
    await assert.rejects(form.send(sale, server.post), { kind: "unknown", message: /Não dá para saber se entrou\.$/ });
    server.then(new ApiError(409, WRITE_UNKNOWN));
    await assert.rejects(form.send(sale, server.post), { kind: "unknown", message: "Não dá para saber se entrou." });
    assert.deepEqual(server.sent, [["codigo-1", "1"], ["codigo-1", "2"]]);
    form.release();
    await form.send(sale, server.post);
    assert.deepEqual(server.sent[2], ["codigo-2", "1"]);
  }
  const card = (onRelease) => renderToStaticMarkup(h(WriteError, { onRelease, children: WRITE_UNKNOWN }));
  assert.ok(card(() => {}).includes("Conferi a lista e não entrou"));
  assert.ok(!card().includes("Conferi"));
});

test("A sem resposta, muda para B, B é recusado, volta para A: o código continua o de A", async () => {
  const server = guard();
  const form = formCode(maker());
  server.then("lose");
  await assert.rejects(form.send(sale, server.post), { kind: "lost" });
  await assert.rejects(form.send("venda de 2", server.post), { kind: "changed" });
  server.then(new ApiError(400, "Preencha o valor."));
  await assert.rejects(form.send("venda de 2", server.post), { message: "Preencha o valor." });
  assert.deepEqual(await form.send(sale, server.post), { id: 1 });
  assert.deepEqual(server.sent.at(-1), ["codigo-1", "2"]);
  assert.equal(server.entered.size, 1);
});

test("A sem resposta e B gravado: lançar A outra vez no mesmo formulário avisa antes", async () => {
  const server = guard();
  const form = formCode(maker());
  server.then("lose");
  await assert.rejects(form.send(sale, server.post), { kind: "lost" });
  await assert.rejects(form.send("venda de 2", server.post), { kind: "changed" });
  await form.send("venda de 2", server.post);
  await assert.rejects(form.send(sale, server.post), { kind: "repeated" });
  await form.send("outra venda", server.post);
});

test("formulário fechado sem resposta: lançar igual em outro avisa uma vez, e o toque seguinte grava", async () => {
  const server = guard();
  const [newId, page] = [maker(), []];
  server.then("lose");
  await assert.rejects(formCode(newId, page).send(sale, server.post), { kind: "lost" });
  const other = formCode(newId, page);
  await other.send("venda de 2", server.post);
  await assert.rejects(other.send(sale, server.post), {
    kind: "repeated",
    message: "Uma gravação igual a esta ficou sem resposta e pode ter entrado.",
  });
  assert.equal(server.sent.length, 2, "o aviso não envia nada");
  await other.send(sale, server.post);
  assert.deepEqual(server.sent.at(-1), ["codigo-3", "1"]);
  assert.equal(page.length, 0);
});

test("formulário fechado no meio do envio também conta como sem resposta", async () => {
  const [newId, page] = [maker(), []];
  void formCode(newId, page).send(sale, () => new Promise(() => {}));
  await assert.rejects(formCode(newId, page).send(sale, guard().post), { kind: "repeated" });
});

test("sem resposta e depois senha vencida: a dúvida continua, e entrar de novo leva o mesmo código", async () => {
  const server = guard();
  const form = formCode(maker());
  server.then("lose");
  await assert.rejects(form.send(sale, server.post), { kind: "lost" });
  server.then(new ApiError(401, "Entre de novo."));
  await assert.rejects(form.send(sale, server.post), { message: "Entre de novo." });
  await assert.rejects(form.send("venda de 2", server.post), { kind: "changed" });
  await form.send(sale, server.post);
  assert.deepEqual(server.sent.at(-1), ["codigo-1", "3"]);
  assert.equal(server.entered.size, 1);
});

test("recusa repetida com os mesmos dados leva o mesmo código: o servidor pode ter gravado uma parte", async () => {
  const server = guard();
  const form = formCode(maker());
  for (const _ of [1, 2]) {
    server.then(new ApiError(409, "Abertura falhou. Não repita."));
    await assert.rejects(form.send(sale, server.post), { message: "Abertura falhou. Não repita." });
  }
  assert.deepEqual(server.sent, [["codigo-1", "1"], ["codigo-1", "2"]]);
});

test("resposta perdida e depois muitas tentativas ou senha vencida: a dúvida continua", async () => {
  for (const status of [401, 403, 413, 429]) {
    const server = guard();
    const form = formCode(maker());
    assert.deepEqual(form.unsure(), []);
    server.then("lose");
    await assert.rejects(form.send(sale, server.post));
    server.then(new ApiError(status, "Espere um pouco."));
    await assert.rejects(form.send(sale, server.post), (err) => !(err instanceof Doubt));
    assert.deepEqual(form.unsure(), [sale]);
    await form.send(sale, server.post);
    assert.deepEqual(form.unsure(), []);
    assert.equal(server.entered.size, 1);
  }
});

test("unsure: o que não teve resposta, o deste formulário e o igual de outro já fechado", async () => {
  const server = guard();
  const [newId, page] = [maker(), []];
  const form = formCode(newId, page);
  server.then("lose");
  await assert.rejects(form.send(sale, server.post));
  await assert.rejects(form.send("venda de 2", server.post), { kind: "changed" });
  assert.deepEqual(form.unsure("venda de 2"), [sale], "o que não foi enviado não entra");
  const other = formCode(newId, page);
  assert.deepEqual(other.unsure("venda de 2"), []);
  assert.deepEqual(other.unsure(sale), [sale]);
  server.then(new ApiError(400, "Preencha o valor."));
  await assert.rejects(form.send(sale, server.post));
  assert.deepEqual(form.unsure(), [], "a recusa clara tira a dúvida");
});

// Um formulário com a hora na mão: later(h) passa h horas.
function dated() {
  let t = 1_700_000_000_000;
  const now = () => t;
  const [server, newId, page] = [guard(now), maker(), []];
  return { server, page, form: () => formCode(newId, page, now), later: (hours) => (t += hours * 60 * 60 * 1000) };
}

test("gravou, perdeu a resposta e passou um dia: o toque não envia, e fica 1 gravação", async () => {
  for (const hours of [23, 24, 25, 24 * 30]) {
    const { server, form: open, later } = dated();
    const form = open();
    server.then("lose");
    await assert.rejects(form.send(sale, server.post), { kind: "lost" });
    assert.equal(form.aged(sale), false);
    later(hours);
    assert.equal(form.aged(sale), true, "o aviso que já estava na tela não vale mais");
    for (const _ of [1, 2]) {
      await assert.rejects(form.send(sale, server.post), { kind: "expired", message: /não lembrar mais dele\.$/ });
      assert.equal(form.aged(sale), false, "a lista acabou de ser lida");
    }
    assert.equal(server.entered.size, 1);
    assert.equal(server.sent.length, 1);
    assert.deepEqual(form.unsure(), [sale]);
  }
});

test("depois do prazo, só quem conferiu grava, com outro código", async () => {
  const { server, form: open, later } = dated();
  const form = open();
  server.then(networkError(true));
  await assert.rejects(form.send(sale, server.post), { kind: "lost" });
  later(25);
  await assert.rejects(form.send(sale, server.post), { kind: "expired" });
  form.release();
  assert.deepEqual(await form.send(sale, server.post), { id: 1 });
  assert.deepEqual(server.sent.at(-1), ["codigo-2", "1"]);
});

test("antes do prazo nada muda, e o prazo conta do primeiro envio", async () => {
  const { server, form: open, later } = dated();
  const form = open();
  server.then("lose");
  await assert.rejects(form.send(sale, server.post), { kind: "lost" });
  later(22);
  server.then("lose");
  await assert.rejects(form.send(sale, server.post), { kind: "lost" });
  later(0.9);
  assert.equal(form.aged(sale), false);
  later(0.2);
  await assert.rejects(form.send(sale, server.post), { kind: "expired" });
  assert.deepEqual(server.sent, [["codigo-1", "1"], ["codigo-1", "2"]]);
  assert.equal(server.entered.size, 1);
});

test("depois do prazo vale também para “não dá para saber” e para a recusa com parte gravada", async () => {
  for (const err of [new ApiError(409, WRITE_UNKNOWN), new ApiError(409, "Abertura falhou. Não repita.")]) {
    const { server, form: open, later } = dated();
    const form = open();
    server.then(err);
    await assert.rejects(form.send(sale, server.post));
    later(24);
    await assert.rejects(form.send(sale, server.post), { kind: "expired" });
    assert.equal(server.sent.length, 1);
  }
});

test("depois do prazo, o envio igual de um formulário fechado ainda avisa, e o aviso velho não libera", async () => {
  const { server, form: open, later } = dated();
  server.then("lose");
  await assert.rejects(open().send(sale, server.post), { kind: "lost" });
  later(30);
  const other = open();
  await assert.rejects(other.send(sale, server.post), { kind: "repeated" });
  later(24);
  assert.equal(other.aged(sale), true);
  await assert.rejects(other.send(sale, server.post), { kind: "repeated" }, "a lista lida ontem não conta");
  assert.equal(server.entered.size, 1);
  await other.send(sale, server.post);
  assert.deepEqual(server.sent.at(-1), ["codigo-2", "1"]);
});

test("o aviso vencido não promete que repetir é seguro nem que a lista está nova", () => {
  assert.doesNotMatch(agedAdvice, /não grava outra vez|acabou de ser atualizada/);
  assert.match(agedAdvice, /confira antes de gravar/);
});

test("só quem manda conferir fala da lista, e diz que ela foi atualizada", () => {
  for (const kind of ["unknown", "changed", "repeated", "expired"]) {
    assert.match(doubtAdvice[kind], /^A lista acabou de ser atualizada: confira/);
  }
  assert.ok(new Doubt("lost", "x") instanceof Error);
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
  for (const text of [WRITE_ENTERED, WRITE_NOT_SAVED, WRITE_UNKNOWN]) {
    assert.ok(go.includes(`= "${text}"`), text);
  }
  const keep = Number(go.match(/writeKeep = (\d+) \* time\.Hour/)[1]);
  assert.equal(CODE_LIFE_MS, (keep - 1) * 60 * 60 * 1000, "o prazo da tela tem uma hora de folga");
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
