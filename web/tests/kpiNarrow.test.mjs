import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// G758: de 1024 a 1279, com o menu aberto, os 4 quadros de Pedidos têm ~165 px e o
// dinheiro cortava ao lado do ícone. Nessa faixa o ícone sobe para a linha do nome.
const kpi = readFileSync(new URL("../src/components/ui/kpi.tsx", import.meta.url), "utf8");
const page = readFileSync(new URL("../src/components/PedidosPage.tsx", import.meta.url), "utf8");

test("o quadro estreito só muda entre lg e xl, e só quando pedido", () => {
  assert.match(kpi, /narrowLg && "lg:max-xl:grid lg:max-xl:gap-x-2 lg:max-xl:p-3"/);
  assert.match(kpi, /narrowLg && "lg:max-xl:contents"/);
  assert.match(kpi, /narrowLg && "lg:max-xl:col-span-2"/);
  // Sem a opção, o quadro fica como sempre foi nas outras telas.
  assert.match(kpi, /"sticker grid grid-cols-\[auto_minmax\(0,1fr\)\] content-center items-center gap-x-2 rounded-\[14px\] bg-panel p-3 sm:flex sm:gap-3 sm:p-4"/);
});

test("os 4 quadros de Pedidos usam o quadro estreito", () => {
  const start = page.indexOf('<div className="grid grid-cols-2 gap-3 lg:grid-cols-4">');
  const grid = page.slice(start, page.indexOf("{tokenCard}", start));
  assert.equal((grid.match(/<Kpi\b/g) ?? []).length, 4);
  assert.equal((grid.match(/\bnarrowLg\b/g) ?? []).length, 4);
  assert.match(grid, /label="Receita paga"/);
});
