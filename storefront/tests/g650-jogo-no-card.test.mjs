import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G650 (Designer, design.md "#489, #488, #486, G391 e G650", item 5): na busca que mistura
// jogos, o card diz de que jogo é a carta. Com um jogo só, nada muda.
const { searchCatalog } = await import("../lib/search.ts");
const { mixesGames } = await import("../lib/games.ts");

const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const raw = JSON.parse(readFileSync(new URL("./busca-catalogo.json", import.meta.url), "utf8"));
const CATALOG = {
  singles: raw.singles.map((s) => ({ kind: "single", set: "", language: "", ...s })),
  sealed: raw.sealed.map((s) => ({ kind: "sealed", set: "", ...s })),
  accessories: raw.accessories.map((s) => ({ kind: "accessory", game: "acessorios", set: "", ...s })),
  soldOut: { singles: [], sealed: [], accessories: [] },
};
const cartas = (term) => searchCatalog(CATALOG, term).singles;

test("G650: \"025\" traz Pokémon e One Piece, e o card mostra o jogo", () => {
  const lista = cartas("025");
  assert.deepEqual([...new Set(lista.map((s) => s.game))].sort(), ["onepiece", "pokemon"]);
  assert.equal(mixesGames(lista), true);
});

test("G650: \"charizard\" é um jogo só, e o card fica como hoje", () => {
  const lista = cartas("charizard");
  assert.ok(lista.length >= 2);
  assert.equal(mixesGames(lista), false);
});

test("G650: com o filtro num jogo só, a linha some", () => {
  const pokemon = cartas("025").filter((s) => s.game === "pokemon");
  assert.equal(mixesGames(pokemon), false);
  assert.equal(mixesGames([]), false);
});

test("G650: selado e acessório não contam como jogo da lista", () => {
  const carta = { kind: "single", game: "pokemon" };
  assert.equal(mixesGames([carta, { kind: "sealed", game: "onepiece" }]), false);
  assert.equal(mixesGames([carta, { kind: "accessory", game: "acessorios" }]), false);
  // Na aba Cartas a lista vem sem "kind" e conta igual.
  assert.equal(mixesGames([{ game: "pokemon" }, { game: "riftbound" }]), true);
});

test("G650: a linha do jogo fica logo depois da linha do número, como desenhado", () => {
  const card = le("components/SingleCard.tsx");
  assert.match(card, /showGame = false,/);
  assert.match(
    card,
    /<\/p>\n\s*\{showGame && <p className="mt-0\.5 truncate text-xs font-semibold text-white">\{item\.gameLabel\}<\/p>\}\n\s*<\/div>/,
  );
  // Só uma linha do jogo no card.
  assert.equal(card.match(/>\{item\.gameLabel\}</g).length, 1);
});

test("G650: só a busca liga a linha (aba Tudo e aba Cartas)", () => {
  const results = le("components/search/Results.tsx");
  assert.match(results, /const showGame = mixesGames\(list\);/);
  assert.match(results, /<SingleCard key=\{p\.slug\} item=\{p\} showLanguage showGame=\{showGame\} \/>/);
  const browse = le("components/singles/SinglesBrowse.tsx");
  // Na aba Cartas conta a lista já filtrada, e só quando há termo de busca.
  assert.match(browse, /const showGame = Boolean\(searchTerm\) && mixesGames\(filtered\);/);
  assert.match(browse, /showGame=\{showGame\} \/>/);
  // Home, página da carta e "Não achamos": o card fica como hoje.
  for (const f of ["app/page.tsx", "app/carta/[slug]/page.tsx", "components/search/NoResults.tsx"]) {
    const text = le(f);
    assert.match(text, /<SingleCard /, f);
    assert.doesNotMatch(text, /showGame/, f);
  }
});
