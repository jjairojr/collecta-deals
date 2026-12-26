import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { ROW_LIMIT, bulkHiddenNote, moreRows, rowLimitFor, rowsNote, shownRows } = await vite.ssrLoadModule("/src/stockRows.ts");

const list = (n) => Array.from({ length: n }, (_, i) => ({ id: `t${i}` }));

test("Anúncios desenha 200 linhas e o resto sob demanda (G1237)", () => {
  assert.equal(ROW_LIMIT, 200);
  const all = list(551);
  assert.equal(shownRows(all, ROW_LIMIT).length, 200);
  assert.equal(shownRows(all, ROW_LIMIT)[199].id, "t199");
  assert.equal(shownRows(all, 400).length, 400);
  assert.equal(shownRows(all, 600).length, 551);
  // Lista curta volta a mesma, sem cópia: nada muda para quem tem menos de 200.
  const few = list(120);
  assert.equal(shownRows(few, ROW_LIMIT), few);
});

test("o item que chegou do cadastro aparece mesmo além do corte", () => {
  const all = list(551);
  assert.equal(shownRows(all, ROW_LIMIT, "t3").length, 200);
  const far = shownRows(all, ROW_LIMIT, "t420");
  assert.equal(far.length, 421);
  assert.equal(far.at(-1).id, "t420");
  assert.equal(shownRows(all, ROW_LIMIT, "sumiu").length, 200);
});

test("botão e avisos contam o que falta", () => {
  assert.equal(moreRows(200, 551), 200);
  assert.equal(moreRows(400, 551), 151);
  assert.equal(moreRows(551, 551), 0);
  assert.equal(rowsNote(200, 551), "Mostrando 200 de 551. A busca e os filtros alcançam o resto na hora.");
  assert.equal(rowsNote(120, 120), null);
  assert.equal(bulkHiddenNote(200, 551), "Inclui 351 itens da lista que ainda não aparecem na tela.");
  assert.equal(bulkHiddenNote(200, 201), "Inclui 1 item da lista que ainda não aparece na tela.");
  assert.equal(bulkHiddenNote(551, 551), null);
});

test("a tela desenha a lista cortada e não a inteira", () => {
  const src = readFileSync(new URL("../src/components/StockPage.tsx", import.meta.url), "utf8");
  assert.match(src, /shownRows\(visible, limit, keepId\)/);
  assert.match(src, /\{shown\.map\(\(t\) => \(\s*<StockRow/);
  assert.doesNotMatch(src, /\{visible\.map\(\(t\) => \(\s*<StockRow/);
  // Selecionar todas pega só o que está desenhado.
  assert.match(src, /shown\.every\(\(t\) => selected\.has\(t\.id\)\)/);
  assert.match(src, /Mostrar mais \{more\}/);
});

test("G1249: buscar e limpar a busca depois de Mostrar mais volta ao corte de 200", () => {
  // A chave é a da tela: busca|só fora do site|só fora da Liga|ordem|direção.
  const all = "|false|false|total|desc";
  const luffy = "luffy|false|false|total|desc";
  let limit = { key: all, n: ROW_LIMIT };
  assert.equal(rowLimitFor(limit, all), limit, "a mesma lista guarda o corte, sem objeto novo");
  // Mostrar mais duas vezes: 600 linhas.
  limit = { key: all, n: 600 };
  assert.equal(rowLimitFor(limit, all).n, 600);
  // A busca começa no corte.
  limit = rowLimitFor(limit, luffy);
  assert.deepEqual(limit, { key: luffy, n: ROW_LIMIT });
  // Limpar a busca: antes voltavam as 600 linhas do Mostrar mais antigo.
  limit = rowLimitFor(limit, all);
  assert.deepEqual(limit, { key: all, n: ROW_LIMIT });
  assert.equal(shownRows(list(551), limit.n).length, 200);
});

test("G1249: Anúncios guarda o corte da lista nova, e não o da lista de antes", () => {
  const page = readFileSync(new URL("../src/components/StockPage.tsx", import.meta.url), "utf8");
  assert.match(page, /const rowLimit = rowLimitFor\(limitFor, listKey\);/);
  assert.match(page, /if \(rowLimit !== limitFor\) \{\s*setLimitFor\(rowLimit\);/);
  assert.doesNotMatch(page, /limitFor\.key === listKey \? limitFor\.n : ROW_LIMIT/);
});
