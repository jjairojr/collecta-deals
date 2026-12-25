import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

// G1090 (parte 1): os nomes em português de MEG e TWM já estão no ar (#478), mas nenhum
// teste os travava. Cartas inventadas, no formato do catálogo.
const { cardTitle, TITLE_MAX } = await import("../lib/titles.ts");
const { setLabel, setTitleName } = await import("../lib/sets.ts");
const { searchCatalog } = await import("../lib/search.ts");

const carta = (name, number, set, variant = "") => ({ game: "pokemon", gameLabel: "Pokémon", name, number, set, variant });

test("MEG e TWM têm o nome em português no título da carta", () => {
  assert.deepEqual(setTitleName("pokemon", "MEG"), { name: "Megaevolução", pt: true });
  assert.deepEqual(setTitleName("pokemon", "TWM"), { name: "Máscaras do Crepúsculo", pt: true });
  const casos = [
    [carta("Mega Lucario ex", "077", "MEG"), "Mega Lucario ex 077 – Megaevolução – Pokémon | Collecta"],
    [carta("Mega Gardevoir ex", "178/132", "MEG"), "Mega Gardevoir ex 178/132 – Megaevolução – Pokémon"],
    [carta("Pikachu", "094", "TWM"), "Pikachu 094 – Máscaras do Crepúsculo – Pokémon | Collecta"],
    [carta("Greninja ex", "214", "TWM", "Foil"), "Greninja ex 214 – Máscaras do Crepúsculo – Pokémon"],
  ];
  for (const [item, esperado] of casos) {
    const t = cardTitle(item);
    assert.equal(t, esperado, item.name);
    assert.ok(t.length <= TITLE_MAX, t);
    assert.doesNotMatch(t, /Mega Evolution|Twilight Masquerade| – (MEG|TWM) – /, t);
  }
});

test("o rótulo da coleção segue em inglês e a busca acha pelas duas línguas", () => {
  assert.equal(setLabel("pokemon", "MEG"), "MEG Mega Evolution");
  assert.equal(setLabel("pokemon", "TWM"), "TWM Twilight Masquerade");
  const avulsa = (slug, set, name, number) => ({ kind: "single", slug, game: "pokemon", gameLabel: "Pokémon", set, name, number, variant: "", condition: "NM", language: "", price: 10 });
  const catalog = {
    singles: [avulsa("lucario", "MEG", "Mega Lucario ex", "077"), avulsa("pikachu", "TWM", "Pikachu", "094")],
    sealed: [],
    accessories: [],
    soldOut: { singles: [], sealed: [], accessories: [] },
  };
  const achou = (term) => searchCatalog(catalog, term).singles.map((s) => s.slug);
  assert.deepEqual(achou("megaevolução"), ["lucario"]);
  assert.deepEqual(achou("megaevolucao"), ["lucario"]);
  assert.deepEqual(achou("mega evolution"), ["lucario"]);
  assert.deepEqual(achou("máscaras do crepúsculo"), ["pikachu"]);
  assert.deepEqual(achou("twilight masquerade"), ["pikachu"]);
});
