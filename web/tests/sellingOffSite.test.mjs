import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { sameByName, sellingNote, sellingOffSite, sellingTitle, today, whyOffSite } = await vite.ssrLoadModule(
  "/src/sellingOffSite.ts",
);
const { default: SellingOffSiteNotice } = await vite.ssrLoadModule("/src/components/SellingOffSiteNotice.tsx");

// Dados inventados, no formato do estoque. Os 4 selados são os da compra de 22/12 (G1208).
const DAY = "2026-12-26";
const item = (id, name, qty, more = {}) => ({
  id, name, number: "", kind: "sealed", qty, buyBRL: 100, status: "holding", realized: false, ...more,
});
const sale = (id, name, channel, sellDate, qty, more = {}) => ({
  id, name, number: "", qty, buyBRL: 0, status: "sold", realized: true, channel, sellDate, ...more,
});

const hadou = item("hadou", "(JP) Booster Box - Hadou Seeker (M7)", 19);
const espeon = item("espeon", "(JP) Set Especial - Espeon & Umbreon", 6, { listed: true });
const kanto = item("kanto", "(JP) Set Charmander, Squirtle e Venusaur", 30);
const opday = item("opday", "ONE PIECE DAY '26", 10);

const compra2212 = [
  hadou,
  espeon,
  kanto,
  opday,
  // Hadou: 1 no balcão, ligada ao item; 5 na Liga sem lastro, com o nome em inglês.
  sale("v1", hadou.name, "balcao", "2026-12-23", 1, { kind: "sealed", splitFrom: "hadou" }),
  sale("v2", "(JAP) Caixa de Booster - Aura Seeker", "liga", "2026-12-21", 4, { semLastro: true }),
  sale("v3", "(JAP) Caixa de Booster - Aura Seeker", "liga", "2026-12-25", 1, { semLastro: true }),
  // Espeon: no site, mas sem Pix; vendeu 2 na Liga.
  sale("v4", espeon.name, "liga", "2026-12-24", 2, { kind: "sealed", splitFrom: "espeon" }),
  // ONE PIECE DAY: venda velha no balcão e venda no site não contam.
  sale("v5", opday.name, "balcao", "2026-11-20", 1, { kind: "sealed", splitFrom: "opday" }),
  sale("v6", opday.name, "site", "2026-12-24", 1, { kind: "sealed", splitFrom: "opday" }),
];

const ids = (list) => list.map((s) => s.item.id);

test("compra de 22/12: avisa o Hadou (balcão e Liga sem lastro pelo nome) e o Espeon; Kanto e ONE PIECE DAY não", () => {
  const found = sellingOffSite(compra2212, DAY);
  assert.deepEqual(ids(found), ["hadou", "espeon"]);
  const [h1, e1] = found;
  assert.deepEqual({ liga: h1.liga, balcao: h1.balcao, byName: h1.byName, lastSale: h1.lastSale }, {
    liga: 5, balcao: 1, byName: 5, lastSale: "2026-12-25",
  });
  assert.equal(
    sellingNote(h1),
    "19 em estoque · oculto e sem Pix · vendeu 5 na Liga e 1 no balcão · última em 25/12 · 5 sem lastro, ligadas pelo nome",
  );
  assert.equal(sellingNote(e1), "6 em estoque · sem Pix · vendeu 2 na Liga · última em 24/12");
});

test("item no site com venda na Liga não entra", () => {
  const onSale = item("onsale", "(JP) Booster Box - Mega Dream", 3, { listed: true, askBRL: 500, cardBRL: 550 });
  const trades = [onSale, sale("s", onSale.name, "liga", "2026-12-24", 1, { splitFrom: "onsale" })];
  assert.deepEqual(sellingOffSite(trades, DAY), []);
});

test("Pix abaixo da metade do cartão conta como fora do site", () => {
  const cheap = item("cheap", "(JP) Booster Box - Mega Dream", 3, { listed: true, askBRL: 100, cardBRL: 550 });
  const trades = [cheap, sale("s", cheap.name, "balcao", "2026-12-24", 1, { splitFrom: "cheap" })];
  assert.deepEqual(ids(sellingOffSite(trades, DAY)), ["cheap"]);
  assert.equal(whyOffSite(cheap), "Pix abaixo da metade do cartão");
  assert.equal(whyOffSite({ listed: false, askBRL: 100 }), "oculto");
});

test("baixa (aberto, perda, brinde, uso) e venda na MyP não contam como venda fora do site", () => {
  const trades = [
    hadou,
    sale("w", hadou.name, "balcao", "2026-12-24", 1, { splitFrom: "hadou", writeOff: "aberto" }),
    sale("m", hadou.name, "myp", "2026-12-24", 1, { splitFrom: "hadou" }),
  ];
  assert.deepEqual(sellingOffSite(trades, DAY), []);
});

test("30 dias: conta desde 26/11 até hoje; antes e depois disso, não", () => {
  const at = (d) => sellingOffSite([hadou, sale("s", hadou.name, "liga", d, 1, { splitFrom: "hadou" })], DAY).length;
  assert.equal(at("2026-11-26"), 1);
  assert.equal(at(DAY), 1);
  assert.equal(at("2026-11-25"), 0);
  assert.equal(at("2026-12-27"), 0);
});

test("pelo nome: idioma diferente, item que não é selado ou dois itens iguais não ligam", () => {
  assert.equal(sameByName("(JAP) Caixa de Booster - Aura Seeker", hadou), true);
  assert.equal(sameByName("(PT-BR) Caixa de Booster - Aura Seeker", hadou), false);
  assert.equal(sameByName("(JAP) Caixa de Booster", hadou), false);
  assert.equal(sameByName("(JAP) Caixa de Booster - Mega Dream", hadou), false);

  const ptbr = [hadou, sale("s", "(PT-BR) Caixa de Booster - Aura Seeker", "liga", "2026-12-24", 1, { semLastro: true })];
  assert.deepEqual(sellingOffSite(ptbr, DAY), []);

  const card = item("card", "Hadou Seeker", 2, { kind: undefined, number: "001/100" });
  const toCard = [card, sale("s", "Hadou Seeker", "liga", "2026-12-24", 1, { semLastro: true })];
  assert.deepEqual(sellingOffSite(toCard, DAY), []);

  const twin = item("twin", "(JP) Booster Box - Hadou Seeker (M7) lote 2", 4);
  const two = [hadou, twin, sale("s", "(JAP) Caixa de Booster - Aura Seeker", "liga", "2026-12-24", 1, { semLastro: true })];
  assert.deepEqual(sellingOffSite(two, DAY), []);
});

test("venda que não é sem lastro só liga pelo lote de onde saiu, nunca pelo nome", () => {
  const trades = [hadou, sale("s", "(JAP) Caixa de Booster - Aura Seeker", "liga", "2026-12-24", 1)];
  assert.deepEqual(sellingOffSite(trades, DAY), []);
});

test("hoje vem do relógio local de quem usa o painel", () => {
  assert.equal(today(new Date(2026, 11, 26, 23, 59)), "2026-12-26");
  assert.equal(today(new Date(2026, 0, 5, 0, 1)), "2026-01-05");
});

test("o aviso mostra o título, um botão por item e a nota do sem lastro; sem item, não mostra nada", () => {
  const found = sellingOffSite(compra2212, DAY);
  const html = renderToStaticMarkup(h(SellingOffSiteNotice, { items: found, nameOf: (t) => t.name, onOpen: () => {} }));
  assert.ok(html.includes(sellingTitle(2)));
  assert.ok(html.includes("Vendendo fora do site: 2 itens"));
  assert.equal(html.split('<button type="button"').length - 1, 2);
  assert.ok(html.includes("(JP) Booster Box - Hadou Seeker (M7)</button>"));
  assert.ok(html.includes("Venda sem lastro não baixa o estoque"));
  assert.equal(renderToStaticMarkup(h(SellingOffSiteNotice, { items: [], nameOf: (t) => t.name, onOpen: () => {} })), "");
  assert.equal(sellingTitle(1), "Vendendo fora do site: 1 item vendeu na Liga ou no balcão nos últimos 30 dias e não aparece no site.");
});
