import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { paidWaitLine } from "../src/orderAddress.ts";

// Lote 261 (G807): no celular, Pedidos abre com pedido na tela.
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const page = read("../src/components/PedidosPage.tsx");

test("G807: a descrição de Pedidos diz o que a lista tem, sem travessão", () => {
  const app = read("../src/App.tsx");
  assert.match(app, /description: "Pedidos do site: endereço, frete, rastreio e baixa no estoque\.",/);
  assert.doesNotMatch(app, /Pedidos pagos pelo site/);
});

test("G807: a descrição das páginas some só no celular", () => {
  assert.match(read("../src/components/PageHeader.tsx"), /<p className="mt-0\.5 text-sm text-slate-400 max-md:hidden">\{description\}<\/p>/);
});

test("G807: os cartões ficam a partir de md, iguais a 768 e 1440", () => {
  assert.match(page, /<div className="hidden grid-cols-2 gap-3 md:grid lg:grid-cols-4">\s*<Kpi/);
  assert.equal(page.split("<Kpi\n").length - 1, 4);
});

test("G807: no celular, logo abaixo das abas, a linha do que falta", () => {
  const line = '{!missing && <p className="-mt-4 text-xs text-slate-400 md:hidden">{paidWaitLine(orders)}</p>}';
  const at = page.indexOf(line);
  assert.ok(at > page.indexOf("<ToggleGroup"));
  assert.ok(at < page.indexOf('<div className="hidden grid-cols-2'));
  // Pedido de exemplo (dados inventados): números da tela, sem número inventado.
  const paid = (serviceID) => ({ status: "paid", shipping: { serviceID } });
  const orders = [paid(1), paid(1), paid(-1), paid(-2), { status: "shipped", shipping: { serviceID: 1 } }];
  assert.equal(paidWaitLine(orders).replaceAll(" ", " "), "2 para postar · 1 para retirar · 1 para juntar");
});
