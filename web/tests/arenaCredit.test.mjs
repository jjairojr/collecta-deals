import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { creditLedger, ENTERED_ELSEWHERE, refused, looksLike, retryAt, RETRY_MS } = await vite.ssrLoadModule("/src/arenaCredit.ts");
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
    renderToStaticMarkup(h(UnansweredCredit, { attempt, page: null, reading: false, wait: 0, error: null, onRead: async () => {}, onEntered() {}, onMissing() {}, ...props }));
  const page = (...entries) => ({ entries, nextCursor: null });
  const phrase = "Não sabemos se o crédito entrou. Confira o extrato antes de tentar de novo.";
  for (const html of [card({}), card({ error: "Arena fora do ar." }), card({ page: page(entry), error: "Arena fora do ar." })]) {
    assert.ok(html.includes(phrase));
    assert.ok(!html.includes("Já entrou"), "sem o extrato lido não há o que escolher");
  }
  assert.ok(card({ error: "x" }).includes("Tentar de novo"));
  const html = card({ page: page(entry, old) });
  assert.ok(html.includes("Já entrou") && html.includes("Não entrou, lançar de novo"));
  assert.equal(html.split("Igual a este").length - 1, 1);

  const off = (label, markup) => new RegExp(`<button[^>]*disabled=""[^>]*>${label}`).test(markup);
  assert.ok(!off("Não entrou", html));
  const early = card({ page: page(entry), wait: 12 });
  assert.ok(early.includes("Dá para lançar de novo em 12 s."));
  assert.ok(off("Não entrou", early), "cedo demais para lançar de novo");
  assert.ok(!off("Já entrou", early), "dizer que entrou não precisa esperar");
});

test("o título do aviso acompanha o extrato lido", () => {
  const at = Date.parse("2026-12-11T09:00:00Z");
  const attempt = { requestId: "x", player: ana, data: buy, at, state: "open" };
  const entry = (id, seconds, more = {}) => ({ id, kind: "PURCHASE", amount: 3000, reason: "compra no balcão", createdAt: new Date(at + seconds * 1000).toISOString(), ...more });
  const title = (entries, { wait = 0, nextCursor = null, others } = {}) => {
    const html = renderToStaticMarkup(
      h(UnansweredCredit, { attempt, page: { entries, nextCursor }, others, reading: false, wait, error: null, onRead: async () => {}, onEntered() {}, onMissing() {} }),
    );
    return html.match(/font-semibold">([^<]*)</)[1];
  };

  assert.match(title([entry("e1", 1)]), /^Este crédito aparece no extrato, às .*\d\d:\d\d\. Se for ele, toque em Já entrou\.$/);
  assert.match(title([entry("e1", -1)]), /^Há um crédito igual no extrato, /, "o de 1 s antes pode ser outro, ou o relógio adiantado");
  assert.match(title([entry("e1", -60)]), /^Há um crédito igual no extrato, .* antes deste envio\./, "o de um minuto antes pode ser outro");
  assert.match(title([entry("e1", 1), entry("e0", -60)]), /^Este crédito aparece/);

  assert.match(title([entry("e1", 1)], { others: ["e1"] }), /^Há um crédito igual/, "o que a tela já confirmou não é este");
  assert.match(title([entry("e2", 2), entry("e1", 1)], { others: ["e1"] }), /^Este crédito aparece/);

  const other = entry("e2", 1, { amount: 900 });
  assert.equal(title([other], { wait: 38 }), "Não achamos este crédito no extrato. Dá para lançar de novo em 38 s.");
  assert.equal(title([other]), "Não achamos este crédito no extrato. Pode lançar de novo.");
  assert.equal(title([]), "Não achamos este crédito no extrato. Pode lançar de novo.");
  assert.match(title([other], { nextCursor: "mais" }), /^Não sabemos se o crédito entrou\./, "a página lida não chega até o envio");
  assert.match(title([other, entry("e0", -3600)], { nextCursor: "mais" }), /^Não achamos/);

  const many = [...Array.from({ length: 7 }, (_, i) => entry(`n${i}`, 60 + i, { amount: 900 })), entry("e1", 1)];
  const html = renderToStaticMarkup(
    h(UnansweredCredit, { attempt, page: { entries: many, nextCursor: null }, reading: false, wait: 0, error: null, onRead: async () => {}, onEntered() {}, onMissing() {} }),
  );
  assert.equal(html.split("Igual a este").length - 1, 1, "o lançamento do título aparece mesmo em 8º");
});

test("o lançamento de um crédito confirmado fica guardado, e não conta como o próximo igual", async () => {
  const { store, open } = browser();
  const server = arena();
  const ledger = open();
  await ledger.send(ana, buy, server.post);
  assert.deepEqual(ledger.entries(), ["e1"]);
  server.next({ lose: networkError(true) });
  await assert.rejects(ledger.send(ana, buy, server.post));
  assert.deepEqual(ledger.entries(), ["e1"], "o que ficou sem resposta não é de ninguém ainda");
  assert.deepEqual(creditLedger(store).entries(), ["e1"], "vale na outra aba e depois de recarregar");
  ledger.entered(ledger.list()[0]);
  assert.deepEqual(ledger.entries(), ["e1"]);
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
  assert.ok(retryAt(open) >= before + 25 + RETRY_MS);
  assert.equal(retryAt({ ...open, failedAt: undefined }), open.at + RETRY_MS, "recarregou no meio: conta do envio");
});

// Uma aba: o registro dela e o crédito que preencheu o formulário, como a tela guarda.
function tab(b, post) {
  const ledger = b.open();
  let bound = null;
  return {
    ledger,
    async launch(data, player = ana) {
      const entry = await ledger.send(player, data, post, { bound, bind: (a) => (bound = a) });
      bound = null;
      return entry;
    },
    // O aviso que esta aba mostra, depois do que as outras gravaram.
    warned() {
      ledger.refresh();
      return ledger.list()[0];
    },
    missing() {
      this.missed(this.warned());
    },
    missed(attempt) {
      bound = attempt;
      ledger.missing(attempt);
    },
    reload: () => tab(b, post),
  };
}

// O servidor do painel: um código entra uma vez, e só número de tentativa maior chega à Arena.
function guard() {
  const codes = new Map();
  const entries = [];
  const sent = [];
  let lost = 0;
  return {
    entries,
    sent,
    lose: () => (lost += 1),
    post: async (input, attempt) => {
      sent.push([input.requestId, attempt]);
      const code = codes.get(input.requestId) ?? { attempt: 0, entry: null };
      codes.set(input.requestId, code);
      if (code.entry) return code.entry;
      if (attempt <= code.attempt) throw networkError(true);
      code.attempt = attempt;
      if (lost > 0) {
        lost -= 1;
        throw networkError(true);
      }
      code.entry = { id: `e${entries.length + 1}`, amount: 1 };
      entries.push(code.entry);
      return code.entry;
    },
  };
}

test("duas abas, o crédito não entrou: lançado numa, a outra não lança de novo, nas duas ordens", async () => {
  for (const order of ["quem enviou lança primeiro", "quem respondeu lança primeiro"]) {
    const server = guard();
    const b = browser();
    const [sender, other] = [tab(b, server.post), tab(b, server.post)];
    server.lose();
    await assert.rejects(sender.launch(buy));
    other.missing();
    const [first, second] = order.startsWith("quem enviou") ? [sender, other] : [other, sender];
    await first.launch(buy);
    await assert.rejects(second.launch(buy), { message: ENTERED_ELSEWHERE }, order);
    assert.equal(server.entries.length, 1, order);
    assert.deepEqual(server.sent, [["codigo-1", 1], ["codigo-1", 2]], "o segundo toque não envia nada");
  }
});

test("duas abas, Não entrou nas duas e os dois toques juntos: um crédito, com o mesmo código", async () => {
  const server = guard();
  const b = browser();
  const [one, two] = [tab(b, server.post), tab(b, server.post)];
  server.lose();
  await assert.rejects(one.launch(buy));
  const [attempt] = one.ledger.list();
  one.missed(attempt);
  two.missed(attempt);
  await Promise.allSettled([one.launch(buy), two.launch(buy)]);
  assert.equal(server.entries.length, 1);
  assert.deepEqual([...new Set(server.sent.map(([code]) => code))], ["codigo-1"]);
});

test("o registro sumiu do navegador: o formulário ainda leva o código dele, com tentativa maior", async () => {
  const server = guard();
  const b = browser();
  const [one, two] = [tab(b, server.post), tab(b, server.post)];
  server.lose();
  await assert.rejects(one.launch(buy));
  two.missing();
  b.store.setItem("collecta.arenaCredits", "[]");
  await one.launch(buy);
  b.store.setItem("collecta.arenaCreditsEntered", "[]");
  await two.launch(buy);
  assert.equal(server.entries.length, 1);
  assert.deepEqual(server.sent, [["codigo-1", 1], ["codigo-1", 2], ["codigo-1", 2]]);
});

test("Já entrou numa aba vale na outra, e Não entrou atrasado não reabre o crédito", async () => {
  const server = guard();
  const b = browser();
  const [one, two] = [tab(b, server.post), tab(b, server.post)];
  server.lose();
  await assert.rejects(one.launch(buy));
  const attempt = two.warned();
  two.ledger.entered(attempt);
  one.missed(attempt);
  assert.ok(one.ledger.hasEntered(attempt.requestId));
  assert.deepEqual(one.ledger.list(), []);
  await assert.rejects(one.launch(buy), { message: ENTERED_ELSEWHERE });
  assert.equal(server.sent.length, 1);
});

test("Não entrou atrasado não destrava o envio que a outra aba acabou de fazer", async () => {
  const server = guard();
  const b = browser();
  const [one, two] = [tab(b, server.post), tab(b, server.post)];
  server.lose();
  await assert.rejects(one.launch(buy));
  const [attempt] = one.ledger.list();
  one.missing();
  server.lose();
  await assert.rejects(one.launch(buy));
  two.missed(attempt);
  assert.equal(two.ledger.list()[0].state, "open");
  assert.equal(two.ledger.list()[0].attempt, 2);
  await assert.rejects(two.launch(buy), /Confira o extrato/);
  assert.equal(server.sent.length, 2);
});

test("resposta perdida numa aba depois de a outra dizer Já entrou: o crédito não volta a ficar pendente", async () => {
  const b = browser();
  const [one, two] = [tab(b, null), b.open()];
  await assert.rejects(
    one.ledger.send(ana, buy, async () => {
      two.refresh();
      two.entered(two.list()[0]);
      throw networkError(true);
    }),
  );
  assert.deepEqual(one.ledger.list(), []);
});

test("recarregar a aba não solta a trava, e o mesmo crédito digitado de novo leva o código antigo", async () => {
  const server = guard();
  const b = browser();
  const [one, two] = [tab(b, server.post), tab(b, server.post)];
  server.lose();
  await assert.rejects(one.launch(buy));
  await assert.rejects(two.reload().launch(buy), /Confira o extrato/);
  two.missing();
  await two.reload().launch(buy);
  assert.deepEqual(server.sent, [["codigo-1", 1], ["codigo-1", 2]]);
  await assert.rejects(one.launch(buy), { message: ENTERED_ELSEWHERE });
  assert.equal(server.entries.length, 1);
});

test("com o anterior já lançado na outra aba: dado mudado é outro crédito; igual digitado do zero também", async () => {
  const server = guard();
  const b = browser();
  const [one, two] = [tab(b, server.post), tab(b, server.post)];
  server.lose();
  await assert.rejects(one.launch(buy));
  two.missing();
  await one.launch(buy);
  await two.launch({ ...buy, cents: 5000 });
  await two.launch(buy);
  await one.launch(buy);
  assert.deepEqual(server.sent.slice(2), [["codigo-2", 1], ["codigo-3", 1], ["codigo-4", 1]]);
  assert.equal(server.entries.length, 4);
});

test("o código que entrou fica guardado por um dia, sem nome de jogador", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-11T09:00:00Z") });
  const server = guard();
  const b = browser();
  const ledger = b.open();
  await ledger.send(ana, buy, server.post);
  assert.ok(!b.store.getItem("collecta.arenaCreditsEntered").includes("ana"));
  t.mock.timers.tick(23 * 3_600_000);
  await ledger.send(bia, buy, server.post);
  assert.ok(b.open().hasEntered("codigo-1"));
  t.mock.timers.tick(2 * 3_600_000);
  await ledger.send(bia, buy, server.post);
  assert.ok(!ledger.hasEntered("codigo-1"));
  assert.ok(ledger.hasEntered("codigo-2"));
});

test("falha atrasada do envio antigo não passa por cima da tentativa mais nova da outra aba", async () => {
  const b = browser();
  const [one, two] = [b.open(), b.open()];
  await assert.rejects(
    one.send(ana, buy, async () => {
      two.refresh();
      two.missing(two.list()[0]);
      await assert.rejects(two.send(ana, buy, async () => Promise.reject(networkError(true))));
      throw new ApiError(400, "tarde");
    }),
  );
  assert.equal(one.list()[0].attempt, 2);
  assert.equal(one.list()[0].state, "open");
});
