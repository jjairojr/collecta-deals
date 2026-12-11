import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
after(() => vite.close());
const { missingLanguage, missingPhoto, offSite, otherLots, otherLotsNote, pricedButHidden, saveDoubts, savedListing } =
  await vite.ssrLoadModule("/src/listingCheck.ts");
const { savedRow } = await vite.ssrLoadModule("/src/stockDraft.ts");

const item = (id, more = {}) => ({ id, name: id, number: "", kind: "sealed", qty: 1, buyBRL: 0, delivered: true, ...more });
const live = (id, askBRL, more = {}) => item(id, { askBRL, listed: true, ...more });
const ask = (trades, edits) => {
  const rows = Object.fromEntries(trades.map((t) => [t.id, { ...savedRow(t), ...edits[t.id] }]));
  return saveDoubts(trades, rows, (t) => t.name);
};
const texts = (trades, edits) => ask(trades, edits).prices.map((p) => `${p.name}: ${p.text}`.replaceAll(" ", " "));

test("fora do site: oculto, sem preço ou com preço errado; vendido e à venda não contam", () => {
  const trades = [
    live("no site", 10),
    item("oculto", { askBRL: 10 }),
    live("sem preço", 0),
    live("preço errado", 40, { cardBRL: 100 }),
    item("vendido", { realized: true }),
  ];
  assert.deepEqual(offSite(trades).map((t) => t.id), ["oculto", "sem preço", "preço errado"]);
});

test("sem foto: selado e acessório sem endereço de foto; carta só quando nenhuma arte abre", () => {
  assert.equal(missingPhoto(item("a"), "", false), true);
  assert.equal(missingPhoto(item("a"), "/foto.jpg", false), false);
  assert.equal(missingPhoto(item("a", { kind: "accessory" }), "", false), true);
  assert.equal(missingPhoto(item("a", { kind: undefined }), "", false), false);
  assert.equal(missingPhoto(item("a", { kind: undefined }), "", true), true);
});

test("sem idioma", () => {
  const has = [
    ["Caixa de Booster (PT-BR)", ""],
    ["(ING) Booster Bundle", ""],
    ["Gem Pack Vol.7 (CHN)", ""],
    ["Booster Box Radiance", "JP"],
    ["Booster Box Japonês Mega Dream", ""],
    ["Pikachu", "Foil JP"],
    ["Pikachu", "AR (JP)"],
    ["Pikachu", "ES"],
  ];
  const lacks = [
    ["Booster Box OP18", ""],
    ["Playmat Oficial Edição Limitada Vol.5", ""],
    ["Luffy (Alternate Art)", "Parallel"],
    ["Zoro (Event Pack Vol. 6)", "Foil"],
    ["Esper Deck", "Reprint"],
  ];
  for (const [name, variant] of has) {
    assert.equal(missingLanguage({ name, variant, kind: "sealed" }), false, `${name} ${variant}`);
  }
  for (const [name, variant] of lacks) {
    assert.equal(missingLanguage({ name, variant }), true, `${name} ${variant}`);
  }
  assert.equal(missingLanguage({ name: "Sleeve", kind: "accessory" }), false);
});

test("mesmo produto: aparece nos dois lotes à venda e some com um só", () => {
  const a = live("a", 600, { name: "Booster  Box Alfa" });
  const b = live("b", 650, { name: "booster box alfa" });
  const lots = otherLots([a, b], savedListing);
  assert.equal(lots.get("a").askBRL, 650);
  assert.equal(lots.get("b").askBRL, 600);
  assert.equal(
    otherLotsNote(lots.get("a")).replaceAll(" ", " "),
    "Mesmo produto: outro lote a R$ 650,00. No site vale o menor preço e a maior data de envio.",
  );
  assert.equal(otherLots([a], savedListing).size, 0);
  assert.equal(otherLots([a, { ...b, condition: "PSA 10" }], savedListing).size, 0);
  assert.equal(otherLots([a, { ...b, kind: undefined }], savedListing).size, 0);
});

test("mesmo produto: o lote oculto vê o que está à venda, e o contrário não", () => {
  const lots = otherLots([live("a", 600, { name: "x" }), item("b", { name: "x" })], savedListing);
  assert.deepEqual([...lots.keys()], ["b"]);
});

test("mesmo produto: com três lotes mostra quantos e o mais barato", () => {
  const lots = otherLots([live("a", 600, { name: "x" }), live("b", 650, { name: "x" }), live("c", 620, { name: "x" })], savedListing);
  assert.deepEqual(lots.get("a"), { count: 2, askBRL: 620, cardBRL: 0 });
  assert.match(otherLotsNote(lots.get("a")), /outros 2 lotes, o mais barato a R\$\s620,00/);
});

test("preço abaixo do custo pergunta", () => {
  assert.deepEqual(texts([item("Alfa", { buyBRL: 800 })], { Alfa: { askBRL: 120 } }), ["Alfa: R$ 120,00, e custou R$ 800,00"]);
  assert.deepEqual(texts([item("Alfa", { buyBRL: 800 })], { Alfa: { askBRL: 800 } }), []);
  assert.deepEqual(texts([item("Alfa", { buyBRL: 800 })], { Alfa: { askBRL: 799.99 } }), ["Alfa: R$ 799,99, e custou R$ 800,00"]);
});

test("mais de 5 vezes o custo só pergunta com diferença acima de R$ 50", () => {
  const t = (buyBRL) => [item("Alfa", { buyBRL })];
  assert.deepEqual(texts(t(600), { Alfa: { askBRL: 6000 } }), ["Alfa: R$ 6.000,00, e custou R$ 600,00"]);
  assert.deepEqual(texts(t(600), { Alfa: { askBRL: 3000 } }), []);
  assert.deepEqual(texts(t(5), { Alfa: { askBRL: 55 } }), []);
  assert.equal(texts(t(5), { Alfa: { askBRL: 55.01 } }).length, 1);
});

test("custo vazio ou de até R$ 1 fica fora", () => {
  for (const buyBRL of [0, 0.5, 1]) {
    assert.deepEqual(texts([item("Alfa", { buyBRL })], { Alfa: { askBRL: 6000 } }), []);
    assert.deepEqual(texts([item("Alfa", { buyBRL })], { Alfa: { askBRL: 0.4 } }), []);
  }
});

test("preço que ninguém mudou não pergunta, nem com outra mudança no mesmo item", () => {
  const low = live("Alfa", 100, { buyBRL: 800, cardBRL: 120 });
  assert.deepEqual(texts([low], { Alfa: { imageURL: "/nova.jpg", featured: true } }), []);
  assert.deepEqual(texts([low], { Alfa: { cardBRL: 1000 } }), []);
  assert.deepEqual(texts([low], { Alfa: { askBRL: 0 } }), []);
});

test("vale para o cartão, e os dois preços entram na mesma lista", () => {
  assert.deepEqual(texts([live("Alfa", 900, { buyBRL: 800 })], { Alfa: { cardBRL: 103 } }), [
    "Alfa: R$ 103,00 no cartão, e custou R$ 800,00",
  ]);
  const two = texts([item("Alfa", { buyBRL: 800 }), item("Beta", { buyBRL: 10 })], {
    Alfa: { askBRL: 80, cardBRL: 92 },
    Beta: { askBRL: 250 },
  });
  assert.equal(two.length, 3);
});

test("mais de 5 vezes o outro lote pergunta, com o preço que ele terá depois deste Salvar", () => {
  const lots = [live("a", 60, { name: "Alfa" }), item("b", { name: "Alfa" })];
  assert.deepEqual(texts(lots, { b: { askBRL: 600, listed: true } }), ["Alfa: R$ 600,00, e o outro lote está a R$ 60,00"]);
  assert.deepEqual(texts(lots, { a: { askBRL: 590 }, b: { askBRL: 600, listed: true } }), []);
  const cards = [live("a", 60, { name: "Alfa", cardBRL: 70 }), live("b", 60, { name: "Alfa" })];
  assert.deepEqual(texts(cards, { b: { cardBRL: 700 } }), ["Alfa: R$ 700,00 no cartão, e o outro lote está a R$ 70,00 no cartão"]);
});

test("em trânsito: pergunta ao pôr à venda sem data, e só aí", () => {
  const way = (more) => [item("Alfa", { delivered: undefined, buyBRL: 100, ...more })];
  const asks = (trades, edit) => ask(trades, { Alfa: edit }).inTransit.length;
  assert.equal(asks(way(), { askBRL: 200, listed: true }), 1);
  assert.equal(asks(way(), { askBRL: 200, listed: true, shipsFrom: "2027-01-20" }), 0);
  assert.equal(asks(way(), { askBRL: 200 }), 0);
  assert.equal(asks(way(), { listed: true }), 0);
  assert.equal(asks(way({ delivered: true }), { askBRL: 200, listed: true }), 0);
  assert.equal(asks(way({ askBRL: 200, listed: true }), { askBRL: 210 }), 0);
  assert.equal(asks(way({ askBRL: 200, listed: true, shipsFrom: "2027-01-20" }), { shipsFrom: "" }), 1);
});

test("preço salvo em item oculto", () => {
  const trades = [item("a"), item("b", { askBRL: 10 }), item("c"), live("d", 10)];
  const rows = Object.fromEntries(trades.map((t) => [t.id, savedRow(t)]));
  rows.a.askBRL = 20;
  rows.b.imageURL = "/x.jpg";
  rows.c.askBRL = 20;
  rows.c.listed = true;
  rows.d.askBRL = 20;
  assert.deepEqual(pricedButHidden(trades, rows).map((t) => t.id), ["a"]);
});
