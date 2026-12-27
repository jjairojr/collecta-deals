import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

// G1358: venda sem custo de compra entra no lucro cheio; o Financeiro avisa e leva ao
// filtro "Sem custo" de Compras.
const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { salesWithoutCost, noCostText } = await vite.ssrLoadModule("/src/finance.ts");
const { opensSoldNoCost, purchasesStart, withoutNoCostMark } = await vite.ssrLoadModule("/src/stockView.ts");
const { viewQuery } = await vite.ssrLoadModule("/src/viewQuery.ts");
const { NoCostSalesNotice, NO_COST_LINK, NO_COST_LINK_CLASS } =await vite.ssrLoadModule("/src/components/FinanceiroPage.tsx");

const sale = (extra) => ({ id: "v", game: "onepiece", gameName: "One Piece", qty: 1, buyBRL: 0, valueBRL: 100, ...extra });
const plainSpace = (s) => s.replace(/\u00a0/g, " ");

test("conta só a venda de verdade com custo de compra em branco", () => {
  const sales = [
    sale({ id: "a", valueBRL: 2519.6 }),
    sale({ id: "b", buyBRL: 10, valueBRL: 50 }),
    sale({ id: "c", writeOff: "perda", valueBRL: 0 }),
    sale({ id: "d", writeOff: "brinde", valueBRL: 40 }),
    sale({ id: "e", valueBRL: 0 }),
    sale({ id: "f", valueBRL: 629.9 }),
    sale({ id: "g", buyBRL: 0.01, valueBRL: 5 }),
  ];
  const n = salesWithoutCost(sales);
  assert.equal(n.count, 2);
  assert.equal(Math.round(n.revenueBRL * 100), 314950);
  assert.deepEqual(salesWithoutCost([]), { count: 0, revenueBRL: 0 });
});

test("o texto diz quantas, quanto e que o lucro está inflado", () => {
  assert.equal(noCostText({ count: 0, revenueBRL: 0 }), null);
  assert.equal(plainSpace(noCostText({ count: 1, revenueBRL: 2519.6 })), "1 venda sem custo, R$ 2.519,60; o lucro está inflado.");
  assert.equal(plainSpace(noCostText({ count: 44, revenueBRL: 5101.79 })), "44 vendas sem custo, R$ 5.101,79; o lucro está inflado.");
});

test("o aviso só aparece com venda sem custo e aponta para Vendidos e Sem custo em Compras", () => {
  assert.equal(renderToStaticMarkup(h(NoCostSalesNotice, { sales: [sale({ buyBRL: 5 })] })), "");
  const html = plainSpace(renderToStaticMarkup(h(NoCostSalesNotice, { sales: [sale({ valueBRL: 380 }), sale({ valueBRL: 320 })] })));
  assert.match(html, /2 vendas sem custo, R\$ 700,00; o lucro está inflado\./);
  assert.match(html, /href="\?tab=compras&amp;semcusto=vendidas"/);
  assert.match(html, /Preencher em Compras, filtro “Sem custo”/);
  assert.equal(NO_COST_LINK, "?tab=compras&semcusto=vendidas");
  assert.equal(opensSoldNoCost(NO_COST_LINK), true);
});

test("no celular o link tem pelo menos 44 px de altura, sem mudar o texto", () => {
  const html = plainSpace(renderToStaticMarkup(h(NoCostSalesNotice, { sales: [sale({ valueBRL: 380 })] })));
  const link = html.match(/<a [^>]*>([^<]*)<\/a>/);
  assert.ok(link, "o aviso tem o link");
  const cls = link[0].match(/class="([^"]*)"/)[1].split(" ");
  assert.deepEqual(cls.filter((c) => c.startsWith("max-sm:")).sort(), ["max-sm:inline-flex", "max-sm:items-center", "max-sm:min-h-11"]);
  for (const c of ["underline", "underline-offset-2", "hover:text-amber-200"]) assert.ok(cls.includes(c), c);
  assert.equal(link[1], "Preencher em Compras, filtro “Sem custo”");
  assert.equal(NO_COST_LINK_CLASS, cls.join(" "));
  assert.match(html, /^<p class="text-\[11px\] text-amber-300">/);
});

test("Compras abre no filtro só com a marca certa e a tira do endereço", () => {
  assert.equal(opensSoldNoCost("?tab=compras&semcusto=vendidas"), true);
  assert.equal(opensSoldNoCost("?tab=compras&semcusto=1"), false);
  assert.equal(opensSoldNoCost("?tab=compras"), false);
  assert.equal(opensSoldNoCost(""), false);
  assert.equal(withoutNoCostMark("?tab=compras&semcusto=vendidas&jogo=pokemon"), "?tab=compras&jogo=pokemon");
  assert.equal(withoutNoCostMark("?semcusto=vendidas"), "");
  assert.equal(withoutNoCostMark("?tab=compras"), null);
});

test("com a marca, Compras abre em Itens, Vendidos e Sem custo; sem ela, como sempre", () => {
  assert.deepEqual(purchasesStart("?tab=compras&semcusto=vendidas", "orders"), { tab: "items", status: "sold", noCostOnly: true });
  assert.deepEqual(purchasesStart("?tab=compras", "orders"), { tab: "orders", status: "holding", noCostOnly: false });
  assert.deepEqual(purchasesStart("?tab=compras", "items"), { tab: "items", status: "holding", noCostOnly: false });
});

test("o endereço da tela nova leva a marca do filtro e mantém o resto", () => {
  assert.equal(viewQuery("?tab=financeiro&game=pokemon", "compras", { semcusto: "vendidas" }), "tab=compras&game=pokemon&semcusto=vendidas");
  assert.equal(viewQuery("?tab=financeiro&game=pokemon", "compras"), "tab=compras&game=pokemon");
  assert.equal(viewQuery("?tab=compras&game=pokemon", "deals"), "game=pokemon");
});
