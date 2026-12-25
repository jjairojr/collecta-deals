import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

// G986 (E405): JTG e CZGG com o nome oficial em português (pokemon.com/br, lido em 22/12)
// no título da carta, no título do SEO e na descrição, e não só na página da coleção.
// As cartas são as em estoque no ar em 22/12; os títulos de hoje estão no comentário.
const { cardTitle, cardDescription, collectionTitle, TITLE_MAX } = await import("../lib/titles.ts");
const { setLabel, setName, setTitleName } = await import("../lib/sets.ts");
const { searchCatalog } = await import("../lib/search.ts");

const carta = (name, number, set, variant = "") => ({ game: "pokemon", gameLabel: "Pokémon", name, number, set, variant });

test("JTG e CZGG têm o nome em português", () => {
  assert.deepEqual(setTitleName("pokemon", "JTG"), { name: "Amigos de Jornada", pt: true });
  assert.deepEqual(setTitleName("pokemon", "CZGG"), { name: "Realeza Absoluta", pt: true });
  // A sigla do cadastro em minúsculas ou com hífen acha o mesmo nome.
  assert.equal(setTitleName("pokemon", "jtg").name, "Amigos de Jornada");
});

test("o título da carta sai com o nome em português", () => {
  const casos = [
    // Hoje: "N's Zoroark ex 185 – Journey Together – Pokémon | Collecta".
    [carta("N's Zoroark ex", "185", "JTG"), "N's Zoroark ex 185 – Amigos de Jornada – Pokémon | Collecta"],
    [carta("Blaziken ex (#024/159)", "024", "JTG", "Foil"), "Blaziken ex 024/159 – Amigos de Jornada – Pokémon | Collecta"],
    // Hoje: "Pikachu GG30 – Crown Zenith Galarian Gallery – Pokémon".
    [carta("Pikachu", "GG30", "CZGG"), "Pikachu GG30 – Realeza Absoluta – Pokémon | Collecta"],
    // Hoje as duas voltam à sigla: "Cynthia's Ambition GG60 – CZGG – Pokémon".
    [carta("Cynthia's Ambition", "GG60", "CZGG"), "Cynthia's Ambition GG60 – Realeza Absoluta – Pokémon"],
    [carta("Hisuian Goodra", "GG21", "CZGG", "Foil JP"), "Hisuian Goodra GG21 JP – Realeza Absoluta – Pokémon"],
  ];
  for (const [item, esperado] of casos) {
    const t = cardTitle(item);
    assert.equal(t, esperado, item.name);
    assert.ok(t.length <= TITLE_MAX, t);
  }
});

test("a descrição da carta e a página da coleção dizem o nome em português", () => {
  const d = cardDescription({ ...carta("Pikachu", "GG30", "CZGG"), condition: "NM" });
  assert.match(d, /coleção Realeza Absoluta \(CZGG\),/);
  assert.equal(collectionTitle("pokemon", "JTG", "Pokémon"), "Cartas avulsas Amigos de Jornada (JTG) de Pokémon");
});

test("o rótulo segue em inglês e a busca acha pelos dois nomes", () => {
  assert.equal(setLabel("pokemon", "JTG"), "JTG Journey Together");
  assert.equal(setLabel("pokemon", "CZGG"), "CZGG Crown Zenith Galarian Gallery");
  assert.equal(setName("pokemon", "CZGG"), "Crown Zenith Galarian Gallery Realeza Absoluta");
  const singles = [
    { kind: "single", slug: "pokemon-n-s-zoroark-ex-185-en-nm", game: "pokemon", gameLabel: "Pokémon", set: "JTG", name: "N's Zoroark ex", number: "185", variant: "", condition: "NM", language: "", price: 10 },
    { kind: "single", slug: "pokemon-pikachu-gg30-en-nm", game: "pokemon", gameLabel: "Pokémon", set: "CZGG", name: "Pikachu", number: "GG30", variant: "", condition: "NM", language: "", price: 10 },
  ];
  const catalog = { singles, sealed: [], accessories: [], soldOut: { singles: [], sealed: [], accessories: [] } };
  const sets = (term) => searchCatalog(catalog, term).singles.map((s) => s.set);
  assert.deepEqual(sets("amigos de jornada"), ["JTG"]);
  assert.deepEqual(sets("realeza absoluta"), ["CZGG"]);
  assert.deepEqual(sets("journey together"), ["JTG"]);
  assert.deepEqual(sets("crown zenith"), ["CZGG"]);
});
