import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 181: a tela mostra o nome de carta e de coleção que o #255 deu ao título da aba.

const { browseHeading, cardCollectionName, cardDisplayName, cardHeading, cleanCard, numberHasSet } = await import(
  "../lib/titles.ts"
);
const { MAX_SEARCH_COLLECTIONS, searchedCollections } = await import("../lib/search-collections.ts");

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const card = (o) => ({
  kind: "single", slug: "x", gameLabel: "", variant: "", condition: "NM", language: "", price: 10, ...o,
});

const RAIKOU = card({ game: "pokemon", set: "DLR", name: "Raikou ex (#033/103)", number: "033", variant: "Foil" });
const SCRAGGY = card({ game: "pokemon", set: "DLR", name: "Scraggy (Tournament Pack)", number: "070/103" });
const EEVEE = card({
  game: "pokemon", set: "PRE", name: "Eevee (Master Ball Pattern)", number: "074/131", variant: "Master Ball",
});
const NEWGATE = card({
  game: "onepiece", set: "OP17", name: "Edward.Newgate", number: "OP17-040-TR", variant: "Treasure Rare",
});

test("item 1: o h1 da carta é nome, número e variante, sem repetir o número", () => {
  assert.equal(cardHeading(RAIKOU), "Raikou ex 033/103 Foil");
  assert.equal(cardCollectionName(RAIKOU), "Reinado Delta (DLR)");
  assert.equal(cardHeading(NEWGATE), "Edward.Newgate OP17-040-TR Treasure Rare");
  const view = src("components/product/SingleDetailView.tsx");
  assert.match(view, /\{cardHeading\(item\)\}/);
  assert.match(view, /const meta = \[collection, item\.rarity\]/);
  assert.doesNotMatch(view, /\{item\.name\} \{item\.number\}/);
});

test("item 2: trilha, texto e 'Mais cartas de' com o nome da coleção", () => {
  const view = src("components/product/SingleDetailView.tsx");
  assert.match(view, /label: pixelText\(collection\), href: setPath\(item\.game, item\.set\)/);
  assert.match(view, /label: pixelText\(card\.name\), desktopOnly: true/);
  assert.match(view, /da coleção\{" "\}\s*\{collectionNamed\(item\.game, item\.set\)\}/);
  assert.doesNotMatch(view, /setLabel\(/);
  const page = src("app/carta/[slug]/page.tsx");
  assert.match(page, /const collection = collectionNamed\(item\.game, item\.set\)/);
  assert.doesNotMatch(page, /setLabel\(/);
});

test("itens 3 e 7: h1 da lista com 1 jogo, ou 1 jogo e 1 coleção", () => {
  assert.equal(
    browseHeading({ kind: "Singles", game: ["pokemon"], gameLabel: "Pokémon", sets: ["DLR"] }),
    "Cartas avulsas Reinado Delta (DLR)",
  );
  assert.equal(browseHeading({ kind: "Singles", game: ["pokemon"], gameLabel: "Pokémon", sets: [] }), "Cartas Pokémon avulsas");
  // Fica como hoje: /graduadas, todos os jogos, 2 jogos, 2 coleções.
  assert.equal(browseHeading({ kind: "Graduadas", game: ["pokemon"], gameLabel: "Pokémon", sets: [] }), undefined);
  assert.equal(browseHeading({ kind: "Singles", game: [], gameLabel: "", sets: [] }), undefined);
  assert.equal(browseHeading({ kind: "Singles", game: ["pokemon", "onepiece"], gameLabel: "", sets: [] }), undefined);
  assert.equal(
    browseHeading({ kind: "Singles", game: ["pokemon"], gameLabel: "Pokémon", sets: ["DLR", "PRE"] }),
    undefined,
  );
  const browse = src("components/singles/SinglesBrowse.tsx");
  assert.match(browse, /const heading = current > 1 \? `\$\{shownTitle\} · página \$\{current\}` : shownTitle;/);
  // Cabe em 1 linha a 360 sem descer o 1º preço.
  assert.match(browse, /text-\[27px\] font-bold leading-none text-white min-\[380px\]:text-3xl sm:text-\[38px\]/);
});

test("item 4: card da lista com nome limpo e os parênteses que diferenciam a carta", () => {
  assert.equal(cardDisplayName(RAIKOU), "Raikou ex");
  assert.equal(cleanCard(RAIKOU).number, "033/103");
  assert.equal(cardDisplayName(SCRAGGY), "Scraggy (Tournament Pack)");
  assert.equal(cardDisplayName(EEVEE), "Eevee (Master Ball Pattern)");
  assert.equal(cardDisplayName(NEWGATE), "Edward.Newgate");
  assert.equal(numberHasSet(NEWGATE), true);
  // O "(002)" que só repete o meio do número sai da tela.
  const aa = card({
    game: "onepiece", set: "PRB2", name: "Edward.Newgate (002) (Alternate Art)", number: "ST15-002-AA",
    variant: "Alternate Art",
  });
  assert.equal(cardDisplayName(aa), "Edward.Newgate");
  assert.equal(cardHeading(aa), "Edward.Newgate ST15-002-AA Alternate Art");
  // O Tournament Pack com nome no meio continua.
  const tp = card({
    game: "onepiece", set: "OP14", name: "Miss.Valentine(Mikita) (Tournament Pack 2026 Vol. 3)", number: "OP14-087",
  });
  assert.equal(cardDisplayName(tp), "Miss.Valentine (Mikita) (Tournament Pack 2026 Vol. 3)");
  assert.equal(numberHasSet(RAIKOU), false);
  const single = src("components/SingleCard.tsx");
  assert.match(single, /\{cardDisplayName\(item\)\}/);
});

test("item 4: nome repetido com número diferente não deixa duas cartas iguais", () => {
  const a = card({ game: "onepiece", set: "OP02", name: "Nami", number: "OP02-036" });
  const b = card({ game: "onepiece", set: "EB03", name: "Nami", number: "EB03-053" });
  const shown = [a, b, RAIKOU, SCRAGGY, EEVEE, NEWGATE].map((c) => `${cardDisplayName(c)} ${cleanCard(c).number}`);
  assert.equal(new Set(shown).size, shown.length);
});

test("item 5: a busca pelo nome da coleção leva à página dela", () => {
  const S = [
    { game: "pokemon", set: "DLR" },
    { game: "pokemon", set: "DLR" },
    { game: "pokemon", set: "PRE" },
    { game: "onepiece", set: "OP17" },
  ];
  assert.deepEqual(searchedCollections("reinado delta", S), [{ game: "pokemon", code: "DLR", count: 2 }]);
  assert.deepEqual(searchedCollections("Reinado Delta", S), [{ game: "pokemon", code: "DLR", count: 2 }]);
  assert.deepEqual(searchedCollections("dlr", S), [{ game: "pokemon", code: "DLR", count: 2 }]);
  // O nome do jogo sozinho não é coleção, e carta não é coleção.
  assert.deepEqual(searchedCollections("pokemon", S), []);
  assert.deepEqual(searchedCollections("one piece", S), []);
  assert.deepEqual(searchedCollections("raikou", S), []);
  assert.deepEqual(searchedCollections("", S), []);
  assert.equal(MAX_SEARCH_COLLECTIONS, 2);
  const results = src("components/search/Results.tsx");
  assert.match(results, /searchedCollections\(corrected \?\? term, result\.singles\)/);
  assert.match(results, /Ver coleção \$\{collectionNamed\(c\.game, c\.code\)\}/);
});

test("item 5: com mais de 2 coleções batendo, nenhum botão", () => {
  // A mesma sigla em 3 jogos: 3 coleções batem.
  const three = ["pokemon", "onepiece", "riftbound"].map((game) => ({ game, set: "XYZ" }));
  assert.deepEqual(searchedCollections("xyz", three), []);
  assert.equal(searchedCollections("xyz", three.slice(0, 2)).length, 2);
});

test("item 6: chips do pé com o nome da coleção, 12 à vista e o resto num details", () => {
  const extras = src("components/singles/CategoryExtras.tsx");
  assert.match(extras, /export const SHOWN_SETS = 12;/);
  assert.match(extras, /pixelText\(collectionNamed\(game, s\.code\)\)/);
  assert.match(extras, /others\.slice\(0, SHOWN_SETS\)/);
  assert.match(extras, /<details[^>]*>\s*<summary[^>]*min-h-\[44px\]/);
  assert.match(extras, /VER AS OUTRAS/);
});

test("parêntese colado no nome fica junto do nome, com espaço, no h1 e no card", async () => {
  const { cardTitle } = await import("../lib/titles.ts");
  const valentine = card({
    game: "onepiece", set: "OP14", name: "Miss.Valentine(Mikita) (Tournament Pack 2026 Vol. 3)", number: "OP14-087",
    variant: "Normal",
  });
  assert.equal(cardHeading(valentine), "Miss.Valentine (Mikita) OP14-087 Tournament Pack 2026 Vol. 3 Normal");
  assert.equal(cardDisplayName(valentine), "Miss.Valentine (Mikita) (Tournament Pack 2026 Vol. 3)");
  const mr3 = card({
    game: "onepiece", set: "OP09", name: "Mr.3(Galdino) (056) (Alternate Art)", number: "OP09-056-AA",
    variant: "Alternate Art",
  });
  assert.equal(cardHeading(mr3), "Mr.3 (Galdino) OP09-056-AA Alternate Art");
  assert.equal(cardDisplayName(mr3), "Mr.3 (Galdino)");
  // ")(" não é parêntese colado no nome.
  const sanji = card({
    game: "onepiece", set: "EB04", name: "Sanji (052)(Alternate Art)", number: "EB04-052-AA", variant: "Alternate Art",
  });
  assert.equal(cardHeading(sanji), "Sanji EB04-052-AA Alternate Art");
  assert.equal(cardDisplayName(sanji), "Sanji");
  // cleanCard e o título da aba não mudam.
  assert.equal(cleanCard(valentine).name, "Miss.Valentine");
  assert.match(cardTitle(valentine), /^Miss\.Valentine OP14-087 /);
});
