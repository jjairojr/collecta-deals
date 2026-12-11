import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { listReader } from "../src/listReader.ts";
import { oneWrite } from "../src/oneWrite.ts";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());
const { StaleContext, holdWhile } = await vite.ssrLoadModule("/src/staleList.ts");
const { Button } = await vite.ssrLoadModule("/src/components/ui/button.tsx");

// Uma lista que demora a reler: cada leitura só volta quando o teste manda.
function slowList() {
  const reads = [];
  let state;
  const reader = listReader(
    () => new Promise((resolve, reject) => reads.push({ resolve, reject })),
    () => {},
    (s) => (state = s),
    "x",
  );
  return { reads, reader, state: () => state };
}

test("dois toques com a lista ainda relendo: uma gravação só", async () => {
  const { reads, reader } = slowList();
  const busy = [];
  let done = 0;
  const run = oneWrite((k) => busy.push(k), assert.fail);
  const tap = () =>
    run("a", async () => {
      done += 1;
      await reader.saved("a");
    });

  const first = tap();
  assert.equal(await tap(), false);
  while (reads.length === 0) await null;
  assert.equal(await tap(), false, "gravou, mas a lista não voltou");
  assert.equal(done, 1);
  assert.deepEqual(busy, ["a"], "continua ocupado até a lista voltar");

  reads[0].resolve([]);
  assert.equal(await first, true);
  assert.deepEqual(busy, ["a", null]);
  const again = tap();
  while (reads.length === 1) await null;
  reads[1].resolve([]);
  assert.equal(await again, true);
  assert.equal(done, 2, "com a lista nova na tela, outra ação é outra decisão");
});

test("gravação recusada mostra o erro e libera o botão", async () => {
  const errors = [];
  const run = oneWrite(() => {}, (e) => errors.push(e.message));
  assert.equal(await run("a", async () => Promise.reject(new Error("Já é membro"))), false);
  assert.deepEqual(errors, ["Já é membro"]);
  assert.equal(await run("a", async () => {}), true);
});

test("a releitura que falha deixa os botões desligados até atualizar", async () => {
  const { reads, reader, state } = slowList();
  const saved = reader.saved("a");
  reads[0].reject(new Error("caiu"));
  await saved;
  assert.equal(state().staleAt, "a");
  const off = (value) =>
    renderToStaticMarkup(h(StaleContext.Provider, { value }, h(Button, null, "Aprovar"))).includes('disabled=""');
  assert.ok(off(holdWhile({ at: "a", refresh: reader.load }, false)), "lista velha");
  assert.ok(off(holdWhile(null, true)), "ainda relendo");
  assert.ok(!off(holdWhile(null, false)), "lista em dia");
});
