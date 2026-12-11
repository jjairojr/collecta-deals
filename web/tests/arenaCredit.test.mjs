import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { creditLedger, refused, looksLike, retryAt, RETRY_MS } = await vite.ssrLoadModule("/src/arenaCredit.ts");
const { ApiError, errorMessage, networkError, unreadableError } = await vite.ssrLoadModule("/src/errors.ts");
const { UnansweredCredit } = await vite.ssrLoadModule("/src/components/ArenaPage.tsx");

const ana = { id: "ana", username: "ana", displayName: "Ana Exemplo", arenaMinor: false, pointsBalance: 0 };
const bia = { ...ana, id: "bia", username: "bia", displayName: "Bia Exemplo" };
const buy = { kind: "PURCHASE", cents: 10000, reason: "compra no balcão" };

// O navegador: o que fica guardado sobrevive a trocar de tela e a recarregar.
function browser() {
  const kept = new Map();
  let n = 0;
  const store = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  return { store, open: () => creditLedger(store, () => `codigo-${(n += 1)}`) };
}

// Um servidor da Arena como o do ar: não conhece requestId, então todo envio que chega entra.
function arena() {
  const entries = [];
  const sent = [];
  let answer = null;
  return {
    entries,
    sent,
    next: (fn) => (answer = fn),
    post: async (input) => {
      sent.push(input);
      const reply = answer;
      answer = null;
      if (reply?.refuse) {
        throw reply.refuse;
      }
      const entry = { id: `e${entries.length + 1}`, kind: input.kind, amount: input.cents * 0.3, reason: `${input.reason} (R$ 100,00)`, createdAt: new Date().toISOString() };
      entries.push(entry);
      if (reply?.lose) {
        throw reply.lose;
      }
      return entry;
    },
  };
}

test("resposta perdida com o crédito gravado: trava o jogador, e só ele, até alguém ler o extrato", async () => {
  const b = browser();
  const server = arena();
  const ledger = b.open();
  server.next({ lose: networkError(true) });
  await assert.rejects(ledger.send(ana, buy, server.post));
  assert.equal(server.entries.length, 1, "o crédito entrou");
  assert.equal(ledger.list()[0].state, "open");

  await assert.rejects(ledger.send(ana, buy, server.post), /Confira o extrato/);
  await assert.rejects(ledger.send(ana, { ...buy, cents: 20000 }, server.post), /Confira o extrato/, "mudar o valor não destrava");
  assert.equal(server.sent.length, 1, "nada saiu de novo");

  await ledger.send(bia, buy, server.post);
  assert.equal(server.sent.length, 2, "outro jogador continua liberado");

  const reopened = b.open();
  assert.equal(reopened.list()[0].player.id, "ana", "a trava continua ao trocar de tela ou recarregar");
  await assert.rejects(reopened.send(ana, buy, server.post), /Confira o extrato/);

  reopened.entered(reopened.list()[0]);
  assert.deepEqual(reopened.list(), [], "já entrou: libera e esquece");
  assert.equal(server.sent.length, 2);
});

test("504 e o extrato mostra que não entrou: libera, e a nova tentativa leva o mesmo código", async () => {
  const server = arena();
  const ledger = browser().open();
  server.next({ refuse: new ApiError(504, errorMessage(504, "", true)) });
  await assert.rejects(ledger.send(ana, buy, server.post));
  const [open] = ledger.list();
  assert.equal(open.state, "open");
  ledger.missing(open);
  await ledger.send(ana, buy, server.post);
  assert.equal(server.entries.length, 1);
  assert.equal(server.sent[0].requestId, server.sent[1].requestId);
  assert.deepEqual(ledger.list(), []);
});

test("depois de conferir o extrato, mudar valor, tipo ou motivo é outro lançamento, com outro código", async () => {
  for (const other of [{ ...buy, cents: 5000 }, { ...buy, reason: "outra compra" }, { kind: "ADJUST", amount: 3000, reason: buy.reason }]) {
    const server = arena();
    const ledger = browser().open();
    server.next({ refuse: networkError(true) });
    await assert.rejects(ledger.send(ana, buy, server.post));
    ledger.missing(ledger.list()[0]);
    await ledger.send(ana, other, server.post);
    assert.notEqual(server.sent[0].requestId, server.sent[1].requestId);
  }
});

test("recusa clara não trava: corrige e tenta; sem mudar nada, o código é o mesmo", async () => {
  for (const status of [400, 401, 403, 404, 409]) {
    const server = arena();
    const ledger = browser().open();
    server.next({ refuse: new ApiError(status, "não") });
    await assert.rejects(ledger.send(ana, buy, server.post), /não/);
    assert.equal(ledger.list().filter((a) => a.state === "open").length, 0, `${status} não trava`);
    await ledger.send(ana, buy, server.post);
    assert.equal(server.sent[0].requestId, server.sent[1].requestId);
  }
  const used = "Esse código de envio já foi usado em outro crédito. Confira o extrato.";
  assert.equal(errorMessage(409, JSON.stringify({ message: used }), true), used);
});

test("o que é resposta incerta: conexão caída, 5xx e resposta ilegível", () => {
  for (const err of [networkError(true), unreadableError(200, false, true), unreadableError(200, true, true), new TypeError("x")]) {
    assert.ok(!refused(err));
  }
  for (const status of [500, 502, 503, 504]) {
    assert.ok(!refused(new ApiError(status, "x")));
  }
});

test("dois créditos iguais de propósito, com resposta certa, entram os dois com códigos diferentes", async () => {
  const server = arena();
  const ledger = browser().open();
  await ledger.send(ana, buy, server.post);
  await ledger.send(ana, buy, server.post);
  assert.equal(server.entries.length, 2);
  assert.notEqual(server.sent[0].requestId, server.sent[1].requestId);
  assert.deepEqual(Object.keys(server.sent[0]).sort(), ["cents", "kind", "reason", "requestId", "userId"]);
});

test("dois toques antes da resposta: sai um envio só, mesmo em outra tela ou aba", async () => {
  const b = browser();
  const ledger = b.open();
  let arrive;
  let sent = 0;
  const slow = () => {
    sent += 1;
    return new Promise((resolve) => (arrive = resolve));
  };
  const first = ledger.send(ana, buy, slow);
  await assert.rejects(ledger.send(ana, buy, slow));
  await assert.rejects(b.open().send(ana, buy, slow));
  assert.ok(ledger.isSending(ledger.list()[0].requestId));
  arrive({ id: "e1" });
  await first;
  assert.equal(sent, 1);
  assert.deepEqual(ledger.list(), []);
});

test("navegador que não guarda nada: a trava vale enquanto a página está aberta", async () => {
  const blocked = {
    getItem: () => null,
    setItem: () => {
      throw new Error("cheio");
    },
  };
  for (const store of [null, blocked]) {
    const server = arena();
    const ledger = creditLedger(store, () => "x");
    server.next({ lose: networkError(true) });
    await assert.rejects(ledger.send(ana, buy, server.post));
    await assert.rejects(ledger.send(ana, buy, server.post), /Confira o extrato/);
    assert.equal(server.sent.length, 1);
  }
});

test("o aviso só deixa escolher com o extrato à vista, e marca o lançamento igual", () => {
  const attempt = { requestId: "x", player: ana, data: buy, at: Date.parse("2026-12-11T09:00:00Z"), state: "open" };
  const entry = { id: "e1", kind: "PURCHASE", amount: 3000, reason: "compra no balcão (R$ 100,00)", createdAt: "2026-12-11T09:00:01Z" };
  const old = { ...entry, id: "e0", createdAt: "2026-12-10T09:00:00Z" };
  assert.ok(looksLike(entry, attempt, 3000));
  assert.ok(!looksLike(old, attempt, 3000), "um igual de ontem não é este");

  const card = (props) =>
    renderToStaticMarkup(h(UnansweredCredit, { attempt, entries: null, reading: false, wait: 0, error: null, onRead: async () => {}, onEntered() {}, onMissing() {}, ...props }));
  const phrase = "Não sabemos se o crédito entrou. Confira o extrato antes de tentar de novo.";
  for (const html of [card({}), card({ error: "Arena fora do ar." }), card({ entries: [entry], error: "Arena fora do ar." })]) {
    assert.ok(html.includes(phrase));
    assert.ok(!html.includes("Já entrou"), "sem o extrato lido não há o que escolher");
  }
  assert.ok(card({ error: "x" }).includes("Tentar de novo"));
  const html = card({ entries: [entry, old] });
  assert.ok(html.includes("Já entrou") && html.includes("Não entrou, lançar de novo"));
  assert.equal(html.split("Igual a este").length - 1, 1);

  const off = (label, markup) => new RegExp(`<button[^>]*disabled=""[^>]*>${label}`).test(markup);
  assert.ok(!off("Não entrou", html));
  const early = card({ entries: [entry], wait: 12 });
  assert.ok(early.includes("Dá para lançar de novo em 12 s."));
  assert.ok(off("Não entrou", early), "cedo demais para lançar de novo");
  assert.ok(!off("Já entrou", early), "dizer que entrou não precisa esperar");
});

test("cada envio do mesmo código leva um número maior; código novo começa do 1", async () => {
  const ledger = browser().open();
  const sends = [];
  const results = [networkError(true), new ApiError(400, "sem saldo"), networkError(true), null, null];
  const post = async (input, attempt) => {
    sends.push([input.requestId, attempt]);
    const err = results.shift();
    if (err) throw err;
    return { id: "e" };
  };
  await assert.rejects(ledger.send(ana, buy, post));
  ledger.missing(ledger.list()[0]);
  await assert.rejects(ledger.send(ana, buy, post), /sem saldo/);
  await assert.rejects(ledger.send(ana, buy, post));
  ledger.missing(ledger.list()[0]);
  await ledger.send(ana, buy, post);
  await ledger.send(ana, buy, post);
  assert.deepEqual(sends, [["codigo-1", 1], ["codigo-1", 2], ["codigo-1", 3], ["codigo-1", 4], ["codigo-2", 1]]);
});

test("a espera conta de quando a resposta se perdeu, e não do toque", async () => {
  const b = browser();
  const ledger = b.open();
  const before = Date.now();
  await assert.rejects(
    ledger.send(ana, buy, async () => {
      await new Promise((r) => setTimeout(r, 30));
      throw networkError(true);
    }),
  );
  const [open] = b.open().list();
  assert.ok(retryAt(open) >= before + 30 + RETRY_MS);
  assert.equal(retryAt({ ...open, failedAt: undefined }), open.at + RETRY_MS, "recarregou no meio: conta do envio");
});
