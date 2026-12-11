import assert from "node:assert/strict";
import { test } from "node:test";
import { listReader } from "../src/listReader.ts";

// Um servidor de mentira com uma unidade em estoque: vender sempre entra, ler pode falhar.
function shop() {
  let stock = 1;
  let broken = false;
  const screen = { qty: null, state: { error: null, staleAt: null, loading: true } };
  const fetch = async () => {
    const now = stock;
    if (broken) {
      throw new Error("O servidor não respondeu.");
    }
    return now;
  };
  const reader = listReader(
    fetch,
    (qty) => (screen.qty = qty),
    (state) => (screen.state = state),
    "não carregou",
  );
  return { screen, reader, sell: () => (stock -= 1), setBroken: (v) => (broken = v) };
}

test("a venda entra e a releitura falha: a lista fica marcada como velha no item vendido", async () => {
  const { screen, reader, sell, setBroken } = shop();
  await reader.load();
  assert.deepEqual(screen, { qty: 1, state: { error: null, staleAt: null, loading: false } });

  sell();
  setBroken(true);
  await reader.saved("item-1");
  assert.equal(screen.qty, 1, "a tela ainda mostra a quantidade antiga");
  assert.equal(screen.state.staleAt, "item-1");
  assert.equal(screen.state.error, "O servidor não respondeu.");

  await reader.load();
  assert.equal(screen.state.staleAt, "item-1", "atualizar e falhar de novo não libera");

  setBroken(false);
  await reader.load();
  assert.deepEqual(screen, { qty: 0, state: { error: null, staleAt: null, loading: false } });
});

test("falha na leitura sem gravação antes não diz que algo foi gravado", async () => {
  const { screen, reader, setBroken } = shop();
  setBroken(true);
  await reader.load();
  assert.deepEqual(screen.state, { error: "O servidor não respondeu.", staleAt: null, loading: false });
});

test("a leitura que começou antes da gravação não libera a lista nem traz o valor antigo", async () => {
  const pending = [];
  const seen = [];
  let state;
  const reader = listReader(
    () => new Promise((resolve, reject) => pending.push({ resolve, reject })),
    (v) => seen.push(v),
    (s) => (state = s),
    "não carregou",
  );
  const before = reader.load();
  const after = reader.saved("item-1");
  pending[1].reject(new Error("caiu"));
  await after;
  assert.equal(state.staleAt, "item-1");
  pending[0].resolve("antes da venda");
  await before;
  assert.deepEqual(seen, []);
  assert.equal(state.staleAt, "item-1");
});

test("gravação que pode ter entrado: a lista só volta a valer depois de relida", async () => {
  const { screen, reader, sell, setBroken } = shop();
  await reader.load();
  sell();
  setBroken(true);
  await reader.saved("item-1", true);
  assert.deepEqual(screen.state, { error: "O servidor não respondeu.", staleAt: "item-1", unsure: true, loading: false });
  setBroken(false);
  await reader.load();
  assert.deepEqual(screen, { qty: 0, state: { error: null, staleAt: null, loading: false } });
});

test("outra leitura entra na frente: quem pediu a releitura espera a mais nova chegar", async () => {
  const pending = [];
  let shown = null;
  const reader = listReader(
    () => new Promise((resolve) => pending.push(resolve)),
    (v) => (shown = v),
    () => {},
    "não carregou",
  );
  let done = false;
  const reread = reader.saved("item-1", true).then(() => (done = true));
  const focus = reader.load();
  pending[0]("velha");
  await new Promise((r) => setTimeout(r));
  assert.equal(done, false);
  pending[1]("nova");
  await Promise.all([reread, focus]);
  assert.equal(shown, "nova");
});
