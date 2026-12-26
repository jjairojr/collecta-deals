import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error", optimizeDeps: { noDiscovery: true } });
after(() => vite.close());

const { itemText, keepItem, matchesItem, primeItemTexts } = await vite.ssrLoadModule("/src/stockView.ts");
const { finds, searchWords } = await vite.ssrLoadModule("/src/search.ts");

const none = { q: "", game: "all", kinds: new Set(), status: "all", transitOnly: false, noCostOnly: false };
const items = [
  { name: "Pikachu ex", number: "063/091", set: "SV4a", game: "pokemon", gameName: "Pokémon", buyBRL: 10, realized: false, store: "Loja Exemplo" },
  { name: "Charizard", number: "006", set: "OBF", game: "pokemon", gameName: "Pokémon", buyBRL: 0, realized: true },
  { name: "Capitão Exemplo", number: "TS01-001", set: "TS01", game: "onepiece", gameName: "One Piece", buyBRL: 5, realized: false, store: "Feira São João" },
  { name: "Booster Coleção", number: "", set: "", game: "riftbound", gameName: "Riftbound", buyBRL: 30, realized: false, kind: "sealed" },
];
// A regra de antes, escrita aqui para comparar: o texto inteiro passa por finds a cada item.
const before = (item, q) => finds(`${item.name} ${item.number} ${item.set} ${item.store ?? ""} ${item.gameName}`, q);
const queries = ["", "pika", "PIKA", "pokemon", "pokémon", "capitao", "capitão ts01", "são joão", "sao joao feira", "char 006", "coleção", "colecao booster", "xyz", "  ", "063/091", "one piece"];

test("G1236: a busca com texto pronto acha os mesmos itens de antes", () => {
  primeItemTexts(items);
  for (const q of queries) {
    for (const item of items) {
      const want = before(item, q.trim());
      assert.equal(matchesItem(item, q.trim()), want, `${q} / ${item.name}`);
      assert.equal(keepItem(item, { ...none, q: q.trim() }), want, `keepItem sem palavras: ${q} / ${item.name}`);
      assert.equal(keepItem(item, { ...none, q: q.trim(), words: searchWords(q.trim()) }), want, `keepItem com palavras: ${q} / ${item.name}`);
    }
  }
});

test("G1236: item novo da releitura tem texto novo; o mesmo objeto guarda o seu", () => {
  const a = { ...items[0] };
  assert.equal(itemText(a), itemText(a));
  assert.ok(matchesItem(a, "pikachu"));
  const reread = { ...a, name: "Raichu" };
  assert.ok(!matchesItem(reread, "pikachu"));
  assert.ok(matchesItem(reread, "raichu"));
});
