import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
after(() => vite.close());
const { cancelReasons, isSiteSale, optionLabels, optionNote, reasonOf, saleFacts, siteSaleText } =
  await vite.ssrLoadModule("/src/cancelSale.ts");
const { brl2 } = await vite.ssrLoadModule("/src/format.ts");
const { channelLabels } = await vite.ssrLoadModule("/src/ligasales.ts");

const lot = (over = {}) => ({ id: "lote", name: "Booster Exemplo", qty: 5, askBRL: 20, listed: true, realized: false, ...over });
const sale = (over = {}) =>
  lot({ id: "venda", qty: 3, realized: true, splitFrom: "lote", channel: "liga", sellDate: "2026-12-20", sellPrice: 150, ...over });

const facts = (s) => Object.fromEntries(saleFacts(s).map((f) => [f.label, f.value]));

test("a janela mostra produto, canal, data e valor", () => {
  assert.deepEqual(facts(sale()), {
    Produto: "Booster Exemplo (3 unidades)",
    Canal: channelLabels.liga,
    Data: "20/12/2026",
    Valor: brl2(150),
  });
  assert.equal(facts(sale({ qty: 1 })).Produto, "Booster Exemplo");
  assert.equal(facts(sale({ sellDate: undefined })).Data, "Sem data");
  assert.equal(facts(sale({ writeOff: true })).Valor, "Baixa sem valor");
  assert.equal(facts(sale({ sellCurrency: "USD", sellPrice: 12.5 })).Valor, "US$ 12,50");
});

test("as duas opções têm o nome pedido e dizem o que fazem com o estoque", () => {
  assert.equal(optionLabels.devolver, "Cancelar e devolver ao estoque");
  assert.equal(optionLabels.duplicada, "Apagar lançamento duplicado, sem devolver");
  assert.equal(optionNote("devolver", sale(), lot()), "Voltam 3 unidades para o estoque e para o site.");
  assert.equal(optionNote("devolver", sale({ qty: 1 }), lot({ listed: false })), "Volta 1 unidade para o estoque.");
  assert.equal(optionNote("duplicada", sale(), lot()), "O estoque não muda. Use só quando a mesma venda foi lançada duas vezes e o estoque já está certo. Se ela tirou uma unidade a mais, use Cancelar e devolver.");
});

test("o motivo vem da lista; Outro pede o texto", () => {
  assert.ok(cancelReasons.includes("Outro"));
  assert.equal(reasonOf("", ""), "");
  assert.equal(reasonOf("Cliente desistiu", "ignorado"), "Cliente desistiu");
  assert.equal(reasonOf("Outro", "   "), "");
  assert.equal(reasonOf("Outro", "  comprador sumiu "), "comprador sumiu");
});

test("venda do site fica bloqueada com o aviso do pedido", () => {
  assert.equal(siteSaleText, "Venda do site: o cancelamento e o estorno são feitos no pedido");
  assert.equal(isSiteSale(sale({ channel: "site" })), true);
  assert.equal(isSiteSale(sale()), false);
  assert.equal(isSiteSale(sale({ channel: undefined })), false);
});

const { cancelledDay, filterCancelled, isLigaSale, ligaSaleText, optionShort } = await vite.ssrLoadModule("/src/cancelSale.ts");

test("venda da Liga avisa para cancelar também o pedido na Liga", () => {
  assert.equal(isLigaSale(sale()), true);
  assert.equal(isLigaSale(sale({ channel: "balcao" })), false);
  assert.equal(ligaSaleText, "Venda da Liga: cancele também o pedido na Liga. O estoque de lá volta quando o pedido for cancelado.");
});

const row = (over = {}) => ({
  saleID: "venda",
  option: "devolver",
  reason: "Cliente desistiu",
  by: "Ana",
  at: "2026-12-26T15:00:00-03:00",
  game: "onepiece",
  gameName: "One Piece",
  sale: sale(),
  ...over,
});

test("canceladas usam período, canais e busca da tela", () => {
  const all = [row(), row({ saleID: "b", at: "2026-12-01T12:00:00-03:00", sale: sale({ channel: "balcao", name: "Deckbox" }), by: undefined })];
  const ids = (r) => r.map((c) => c.saleID);
  assert.deepEqual(ids(filterCancelled(all, { from: "", channels: ["liga", "balcao"], q: "" })), ["venda", "b"]);
  assert.deepEqual(ids(filterCancelled(all, { from: "2026-12-20", channels: ["liga", "balcao"], q: "" })), ["venda"]);
  assert.deepEqual(ids(filterCancelled(all, { from: "", channels: ["balcao"], q: "" })), ["b"]);
  assert.deepEqual(ids(filterCancelled(all, { from: "", channels: ["liga", "balcao"], q: "ana" })), ["venda"]);
  assert.deepEqual(ids(filterCancelled(all, { from: "", channels: ["liga", "balcao"], q: "deckbox" })), ["b"]);
  assert.deepEqual(ids(filterCancelled([row({ sale: sale({ channel: undefined }) })], { from: "", channels: ["outros"], q: "" })), ["venda"]);
});

test("a lista mostra o dia e a opção em palavras", () => {
  assert.equal(cancelledDay("2026-12-26T15:00:00-03:00"), "26/12/2026");
  assert.equal(cancelledDay("x"), "Sem data");
  assert.equal(optionShort.devolver, "Devolvida ao estoque");
  assert.equal(optionShort.duplicada, "Duplicada, sem devolver");
});
