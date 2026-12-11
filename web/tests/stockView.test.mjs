import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { itemLook, keepItem, showsEmptyOrder } = await vite.ssrLoadModule("/src/stockView.ts");
const { lotChange, lotFor, lotShort, noteSent } = await vite.ssrLoadModule("/src/sentLot.ts");
const { unitsToSell } = await vite.ssrLoadModule("/src/quantity.ts");
const { expenseLook } = await vite.ssrLoadModule("/src/components/ExpensesPage.tsx");
const { default: WriteError } = await vite.ssrLoadModule("/src/components/WriteError.tsx");

const none = { q: "", game: "all", kinds: new Set(), status: "holding", transitOnly: false, noCostOnly: false };
const card = { name: "Capitão Exemplo", number: "TS01-001", set: "TS01", game: "onepiece", gameName: "One Piece", buyBRL: 10, realized: false, store: "Loja Exemplo" };
const loose = { item: card, order: "" };
const go = { clear: () => "clear", items: () => "items" };
const room = { listed: 3, limit: 200 };
const look = (sent, place, filter = {}, r = room) => itemLook(sent, place, { ...none, ...filter }, r, go);

test("item novo: só manda olhar em outro lugar quando a lista da tela não o mostraria", () => {
  assert.equal(look(loose, { tab: "loose" }), null);
  assert.equal(look(loose, { tab: "items" }, { q: "capitão" }), null);
  assert.equal(look(loose, { tab: "items" }, { q: "loja exemplo" }), null);
  assert.equal(look(loose, { tab: "items" }, { status: "all", transitOnly: true, game: "onepiece", kinds: new Set(["single"]) }), null);
  for (const filter of [{ q: "gama" }, { game: "pokemon" }, { kinds: new Set(["sealed"]) }, { status: "sold" }, { noCostOnly: true }]) {
    const found = look(loose, { tab: "items" }, filter);
    assert.equal(found?.text, "Confira sem o filtro.", JSON.stringify(filter));
    assert.equal(found.go(), "clear");
  }
});

test("item novo em outra compra, ou fora dela, não aparece na lista aberta", () => {
  const inOrder = { item: card, order: "c1" };
  assert.equal(look(inOrder, { tab: "order", id: "c1" }), null);
  assert.equal(look(inOrder, { tab: "order", id: "c2" }).text, "Confira também na outra compra.");
  assert.equal(look(loose, { tab: "order", id: "c1" }).text, "Confira também em Avulsos.");
  const found = look(inOrder, { tab: "loose" });
  assert.equal(found.text, "Confira também em Itens.");
  assert.equal(found.go(), "items");
  assert.equal(look(inOrder, { tab: "items" }), null);
});

test("lista cortada: manda buscar pelo nome", () => {
  assert.match(look(loose, { tab: "items" }, {}, { listed: 201, limit: 200 }).text, /busque pelo nome/);
  assert.equal(look(loose, { tab: "items" }, {}, { listed: 200, limit: 200 }), null);
});

test("os filtros da lista continuam os mesmos", () => {
  const sold = { ...card, realized: true, delivered: true };
  assert.ok(keepItem(card, none) && !keepItem(sold, none));
  assert.ok(keepItem(sold, { ...none, status: "sold" }) && !keepItem(card, { ...none, status: "sold" }));
  assert.ok(!keepItem({ ...card, delivered: true }, { ...none, transitOnly: true }));
  assert.ok(keepItem({ ...card, buyBRL: 0 }, { ...none, noCostOnly: true }));
  assert.ok(!keepItem({ ...card, buyBRL: 0, writeOff: "brinde" }, { ...none, noCostOnly: true }));
  assert.ok(showsEmptyOrder(none) && showsEmptyOrder({ ...none, status: "sold" }));
  assert.ok(!showsEmptyOrder({ ...none, q: "x" }) && !showsEmptyOrder({ ...none, transitOnly: true }));
});

test("despesa de outro mês: o aviso diz o mês, e some quando a tela está nele", () => {
  const november = { date: "2026-11-20", recurring: false, endDate: "" };
  const moved = [];
  const found = expenseLook(november, "2026-12", (m) => moved.push(m));
  assert.equal(found.text, "Confira também em novembro.");
  found.go();
  assert.deepEqual(moved, ["2026-11"]);
  assert.equal(expenseLook(november, "2026-11"), null);
  assert.equal(expenseLook({ ...november, date: "2025-11-20" }, "2026-12").text, "Confira também em novembro de 2025.");
  const rent = { date: "2026-10-01", recurring: true, endDate: "" };
  assert.equal(expenseLook(rent, "2026-12"), null, "a fixa aparece em todos os meses dali em diante");
  assert.equal(expenseLook({ ...rent, endDate: "2026-11-30" }, "2026-12").text, "Confira também em outubro.");
  assert.equal(expenseLook(rent, "2026-09").text, "Confira também em outubro.");
});

test("o aviso mostra onde olhar, com botão quando a tela leva até lá", () => {
  const html = renderToStaticMarkup(
    h(WriteError, { looks: [{ text: "Confira também em novembro.", go() {} }, { text: "Confira também em Avulsos." }] }, "Não dá para saber se entrou."),
  );
  assert.match(html, /<button[^>]*>Confira também em novembro\.<\/button> Confira também em Avulsos\./);
  assert.ok(!html.includes("Conferi a lista"));
});

test("venda de 2 de 3 perdida e depois recusada: o próximo toque nunca vira venda de 1", () => {
  const sent = noteSent([], "2", 3);
  const units = (text, now, inDoubt) => unitsToSell(text, lotFor(sent, text, now, inDoubt));
  // A lista relida já mostra 1. Sem resposta certa, repetir é o mesmo envio.
  assert.equal(units("2", 1, true), 2);
  assert.ok(!lotShort(2, 1, true));
  assert.equal(lotChange(sent, "2", 1), "Antes do envio havia 3 no lote; agora há 1.");
  // Recusada de vez: continua 2, e o botão fica desligado até a pessoa escolher outra.
  assert.equal(units("2", 1, false), 2);
  assert.ok(lotShort(2, 1, false));
  assert.equal(units("1", 1, false), 1);
  assert.ok(!lotShort(1, 1, false));
  // Recusada sem mudar o lote: segue como antes.
  assert.ok(!lotShort(units("2", 3, false), 3, false));
  assert.equal(lotChange(sent, "2", 3), null);
});

test("o lote guardado é o do primeiro envio daquela quantidade", () => {
  let sent = noteSent([], "2", 9);
  sent = noteSent(sent, "2", 7);
  sent = noteSent(sent, "3", 7);
  assert.equal(lotFor(sent, "2", 4, true), 9);
  assert.equal(lotFor(sent, "3", 2, true), 7);
  assert.equal(lotFor(sent, "5", 4, true), 4);
  assert.equal(lotFor(sent, "2", 12, false), 12, "recusada e o lote cresceu: vale o de agora");
});
