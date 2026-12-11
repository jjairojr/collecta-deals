import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
after(() => vite.close());
const {
  dateSpreadsNote,
  missingLabel,
  missingLanguage,
  missingPhoto,
  offSite,
  onlyOnSiteNote,
  otherLots,
  otherLotsNote,
  pricedButHidden,
  saveDoubts,
  savedListing,
  siteNote,
} = await vite.ssrLoadModule("/src/listingCheck.ts");
const { savedRow } = await vite.ssrLoadModule("/src/stockDraft.ts");

const item = (id, more = {}) => ({ id, name: id, number: "", kind: "sealed", qty: 1, buyBRL: 0, delivered: true, ...more });
const live = (id, askBRL, more = {}) => item(id, { askBRL, listed: true, ...more });
const ask = (trades, edits) => {
  const rows = Object.fromEntries(trades.map((t) => [t.id, { ...savedRow(t), ...edits[t.id] }]));
  return saveDoubts(trades, rows, (t) => t.name);
};
const spaces = (s) => s.replaceAll("\u00a0", " ");
const texts = (trades, edits) => ask(trades, edits).prices.map((p) => spaces(`${p.name}: ${p.text}`));

test("fora do site: oculto, sem preço ou com preço errado; vendido e à venda não contam", () => {
  const trades = [
    live("no site", 10),
    item("oculto", { askBRL: 10 }),
    live("sem preço", 0),
    live("preço errado", 40, { cardBRL: 100 }),
    item("vendido", { realized: true }),
  ];
  assert.deepEqual(
    offSite(trades).map((t) => t.id),
    ["oculto", "sem preço", "preço errado"],
  );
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
    assert.equal(missingLanguage({ name, variant, kind: "sealed" }, false), false, `${name} ${variant}`);
    assert.equal(missingLanguage({ name, variant }, true), false, `${name} ${variant}`);
  }
  for (const [name, variant] of lacks) {
    assert.equal(missingLanguage({ name, variant, kind: "sealed" }, false), true, `${name} ${variant}`);
    assert.equal(missingLanguage({ name, variant }, true), true, `${name} ${variant}`);
  }
});

test("sem idioma: carta só no jogo de vários idiomas; acessório nunca", () => {
  assert.equal(missingLanguage({ name: "Luffy" }, false), false);
  assert.equal(missingLanguage({ name: "Luffy", kind: "" }, false), false);
  assert.equal(missingLanguage({ name: "Pikachu" }, true), true);
  assert.equal(missingLanguage({ name: "Sleeve", kind: "accessory" }, true), false);
});

test("as duas faltas são uma etiqueta só", () => {
  assert.deepEqual(
    [missingLabel(true, true), missingLabel(true, false), missingLabel(false, true), missingLabel(false, false)],
    ["sem foto e idioma", "sem foto", "sem idioma", ""],
  );
});

test("mesmo produto: aparece nos dois lotes à venda e some com um só", () => {
  const a = live("a", 600, { name: "Booster  Box Alfa" });
  const b = live("b", 650, { name: "booster box alfa" });
  const lots = otherLots([a, b], savedListing);
  assert.equal(lots.get("a").askBRL, 650);
  assert.equal(lots.get("b").askBRL, 600);
  assert.equal(spaces(otherLotsNote(lots.get("a"))), "Mesmo produto: outro lote a R$ 650,00.");
  assert.equal(otherLots([a], savedListing).size, 0);
  assert.equal(otherLots([a, { ...b, condition: "PSA 10" }], savedListing).size, 0);
  assert.equal(otherLots([a, { ...b, kind: undefined }], savedListing).size, 0);
});

test("mesmo produto: o resultado no site aparece nos dois lotes, e só o que muda", () => {
  const says = (more, other) => {
    const lots = otherLots([live("a", 600, { name: "x", ...more }), live("b", 650, { name: "x", ...other })], savedListing);
    assert.equal(siteNote(lots.get("a")), siteNote(lots.get("b")));
    return spaces(siteNote(lots.get("a")));
  };
  assert.equal(says({}, { shipsFrom: "2027-01-20" }), "No site vale R$ 600,00 e envio a partir de 20/01.");
  assert.equal(
    says({ shipsFrom: "2027-01-05" }, { askBRL: 600, shipsFrom: "2027-01-20" }),
    "No site vale envio a partir de 20/01.",
  );
  assert.equal(says({}, {}), "No site vale R$ 600,00.");
  assert.equal(says({ shipsFrom: "2027-01-20" }, { askBRL: 600, shipsFrom: "2027-01-20" }), "");
});

test("mesmo produto: o lote oculto vê o que está à venda, sem resultado, e o contrário não", () => {
  const lots = otherLots([live("a", 600, { name: "x" }), item("b", { name: "x", shipsFrom: "2027-01-20" })], savedListing);
  assert.deepEqual([...lots.keys()], ["b"]);
  assert.equal(siteNote(lots.get("b")), "");
});

test("mesmo produto: com três lotes mostra quantos e a faixa de preço", () => {
  const three = (c) =>
    otherLots([live("a", 600, { name: "x" }), live("b", 650, { name: "x" }), live("c", c, { name: "x" })], savedListing);
  assert.equal(spaces(otherLotsNote(three(620).get("a"))), "Mesmo produto: outros 2 lotes de R$ 620,00 a R$ 650,00.");
  assert.equal(spaces(otherLotsNote(three(650).get("a"))), "Mesmo produto: outros 2 lotes a R$ 650,00.");
});

test("preço abaixo do custo pergunta", () => {
  assert.deepEqual(texts([item("Alfa", { buyBRL: 800 })], { Alfa: { askBRL: 120 } }), [
    "Alfa: Pix R$ 120,00, e custou R$ 800,00.",
  ]);
  assert.deepEqual(texts([item("Alfa", { buyBRL: 800 })], { Alfa: { askBRL: 800 } }), []);
  assert.deepEqual(texts([item("Alfa", { buyBRL: 800 })], { Alfa: { askBRL: 799.99 } }), [
    "Alfa: Pix R$ 799,99, e custou R$ 800,00.",
  ]);
});

test("mais de 5 vezes o custo só pergunta com diferença acima de R$ 50", () => {
  const t = (buyBRL) => [item("Alfa", { buyBRL })];
  assert.deepEqual(texts(t(600), { Alfa: { askBRL: 6000 } }), ["Alfa: Pix R$ 6.000,00, e custou R$ 600,00."]);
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
    "Alfa: Cartão R$ 103,00, e custou R$ 800,00.",
  ]);
  const two = [item("Alfa", { buyBRL: 800 }), item("Beta", { buyBRL: 10 })];
  const edits = { Alfa: { askBRL: 80, cardBRL: 92 }, Beta: { askBRL: 250 } };
  assert.deepEqual(texts(two, edits), [
    "Alfa: Pix R$ 80,00 e cartão R$ 92,00, e custou R$ 800,00.",
    "Beta: Pix R$ 250,00, e custou R$ 10,00.",
  ]);
  assert.deepEqual(
    ask(two, edits).prices.map((p) => p.count),
    [2, 1],
  );
});

test("mais de 5 vezes o outro lote pergunta, com o preço que ele terá depois deste Salvar", () => {
  const lots = [live("a", 60, { name: "Alfa" }), item("b", { name: "Alfa" })];
  assert.deepEqual(texts(lots, { b: { askBRL: 600, listed: true } }), ["Alfa: Pix R$ 600,00, e o outro lote está a R$ 60,00."]);
  assert.deepEqual(texts(lots, { a: { askBRL: 590 }, b: { askBRL: 600, listed: true } }), []);
  const cards = [live("a", 60, { name: "Alfa", cardBRL: 70 }), live("b", 60, { name: "Alfa" })];
  assert.deepEqual(texts(cards, { b: { cardBRL: 700 } }), ["Alfa: Cartão R$ 700,00, e o outro lote está a R$ 70,00 no cartão."]);
});

test("sem marca de entregue: pergunta ao pôr à venda sem data, e só aí", () => {
  const way = (more) => [item("Alfa", { delivered: undefined, buyBRL: 100, ...more })];
  const asks = (trades, edit) => ask(trades, { Alfa: edit }).undelivered.length;
  assert.equal(asks(way(), { askBRL: 200, listed: true }), 1);
  assert.equal(asks(way(), { askBRL: 200, listed: true, shipsFrom: "2027-01-20" }), 0);
  assert.equal(asks(way(), { askBRL: 200 }), 0);
  assert.equal(asks(way(), { listed: true }), 0);
  assert.equal(asks(way({ delivered: true }), { askBRL: 200, listed: true }), 0);
  assert.equal(asks(way({ askBRL: 200, listed: true }), { askBRL: 210 }), 0);
  assert.equal(asks(way({ askBRL: 200, listed: true, shipsFrom: "2027-01-20" }), { shipsFrom: "" }), 1);
});

test("a pergunta da data conta os outros lotes do produto à venda", () => {
  const lot = (id, more) => item(id, { name: "Alfa", delivered: undefined, buyBRL: 100, ...more });
  const others = (trades, edits) => ask(trades, edits).undelivered.map((t) => t.others);
  const on = { a: { askBRL: 200, listed: true } };
  assert.deepEqual(others([lot("a"), lot("b")], on), [0]);
  assert.deepEqual(others([lot("a"), lot("b", { askBRL: 200, listed: true })], on), [1]);
  assert.equal(dateSpreadsNote(0), "");
  assert.equal(dateSpreadsNote(1), "Já há outro lote à venda. Com data, o site trata os dois como pré-venda.");
  assert.equal(dateSpreadsNote(2), "Já há outros 2 lotes à venda. Com data, o site trata todos como pré-venda.");
});

test("preço salvo em item oculto", () => {
  const trades = [item("a"), item("b", { askBRL: 10 }), item("c"), live("d", 10)];
  const rows = Object.fromEntries(trades.map((t) => [t.id, savedRow(t)]));
  rows.a.askBRL = 20;
  rows.b.imageURL = "/x.jpg";
  rows.c.askBRL = 20;
  rows.c.listed = true;
  rows.d.askBRL = 20;
  assert.deepEqual(
    pricedButHidden(trades, rows).map((t) => t.id),
    ["a"],
  );
});

test("com o filtro ligado, a busca vazia diz que o produto está no site", () => {
  assert.equal(onlyOnSiteNote("Toxel", 2), "Nada fora do site com “Toxel”. Há 2 no site.");
});
