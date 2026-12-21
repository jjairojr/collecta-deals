import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// G829: de 1024 a 1279 a lista de Pedidos encolhe no cartão em vez de rolar de lado.
// A caixa de itens do pedido aberto (G830) já cabe pelo G845; aqui só a lista.
const src = readFileSync(new URL("../src/components/PedidosPage.tsx", import.meta.url), "utf8");

test("lista de Pedidos encolhe de 1024 a 1279 e volta a 900 px no xl", () => {
  assert.match(src, /<Table className="min-w-\[900px\] lg:min-w-0 xl:min-w-\[900px\]">/);
  assert.match(src, /const SNUG = "lg:px-2 xl:px-4";/);
});

test("data vai para baixo do número só de 1024 a 1279", () => {
  assert.match(src, /<TableHead className=\{cn\(SNUG, "lg:hidden xl:table-cell"\)\}>Data<\/TableHead>/);
  assert.match(src, /lg:block xl:hidden">\{fullStamp\(order\.createdAt\)\}<\/div>/);
});

test("nome do comprador corta na lista e o frete quebra linha nessa faixa", () => {
  assert.match(src, /lg:max-w-\[160px\] xl:max-w-\[240px\]/);
  assert.match(src, /lg:whitespace-normal xl:whitespace-nowrap/);
});

test("G830 fica com o G845: o pedido aberto não volta a lg:grid-cols-3", () => {
  assert.match(src, /grid grid-cols-1 gap-4 @3xl:grid-cols-3/);
  assert.doesNotMatch(src, /(?<![\w@])(?:lg|xl):grid-cols-3/);
});
