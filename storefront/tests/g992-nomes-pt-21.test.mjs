import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

// G992 (E405): mais 19 coleções Pokémon com o nome oficial em português (pokemon.com/br,
// lido em 23/12). As cartas são as em estoque no ar em 23/12; os títulos de hoje estão
// no comentário de cada caso.
const { cardTitle, TITLE_MAX } = await import("../lib/titles.ts");
const { setLabel, setTitleName } = await import("../lib/sets.ts");
const { searchCatalog } = await import("../lib/search.ts");

const carta = (name, number, set, variant = "") => ({ game: "pokemon", gameLabel: "Pokémon", name, number, set, variant });

test("LORTG fica com o nome curto da expansão e PRE sai da sigla", () => {
  const casos = [
    // Hoje: "Boss's Orders TG24 – Lost Origin Trainer Gallery – Pokémon".
    [carta("Boss's Orders", "TG24", "LORTG"), "Boss's Orders TG24 – Origem Perdida – Pokémon | Collecta"],
    // Hoje volta à sigla: "Pikachu VMAX TG29/TG30 – LORTG – Pokémon".
    [carta("Pikachu VMAX", "TG29/TG30", "LORTG", "Foil"), "Pikachu VMAX TG29/TG30 – Origem Perdida – Pokémon | Collecta"],
    // Hoje: "Leafeon ex 006/131 Foil – PRE – Pokémon | Collecta".
    [carta("Leafeon ex (#006/131)", "006", "PRE", "Foil"), "Leafeon ex 006/131 – Evoluções Prismáticas – Pokémon"],
    // Hoje: "Dusknoir 070 – Shrouded Fable – Pokémon | Collecta".
    [carta("Dusknoir", "070", "SFA"), "Dusknoir 070 – Fábulas Nebulosas – Pokémon | Collecta"],
  ];
  for (const [item, esperado] of casos) {
    const t = cardTitle(item);
    assert.equal(t, esperado, item.name);
    assert.ok(t.length <= TITLE_MAX, t);
    assert.doesNotMatch(t, /Gallery|Galeria| – (PRE|LORTG) – /, t);
  }
  assert.deepEqual(setTitleName("pokemon", "LORTG"), { name: "Origem Perdida", pt: true });
  assert.deepEqual(setTitleName("pokemon", "PRE"), { name: "Evoluções Prismáticas", pt: true });
  // O nome do filtro ("Fábula Nebulosas") tem erro; vale o da página da expansão.
  assert.equal(setTitleName("pokemon", "SFA").name, "Fábulas Nebulosas");
});

test("SSPR e PGO seguem sem nome em português", () => {
  assert.deepEqual(setTitleName("pokemon", "SSPR"), { name: "Sword & Shield Promo", pt: false });
  assert.deepEqual(setTitleName("pokemon", "PGO"), { name: "Pokémon GO", pt: false });
  assert.equal(cardTitle(carta("Boss's Orders", "SWSH251", "SSPR")), "Boss's Orders SWSH251 – Sword & Shield Promo – Pokémon");
  assert.equal(cardTitle(carta("Dragonite-VSTAR", "081", "PGO")), "Dragonite-VSTAR 081 – Pokémon GO | Collecta");
  // O rótulo da coleção segue em inglês.
  assert.equal(setLabel("pokemon", "LORTG"), "LORTG Lost Origin Trainer Gallery");
  assert.equal(setLabel("pokemon", "SSPR"), "SSPR Sword & Shield Promo");
});

// G996 (Explorer, busca interna, 23/12): "Origem Perdida" mostrava "esgotado" com 5 cartas
// LORTG em estoque, "Raio Preto" não achava nada e "Prismatic Evolutions" achava só a ETB.
test("a busca acha as cartas pelo nome em português e a PRE pelo inglês", () => {
  const avulsa = (slug, set, name, number, variant = "") => ({ kind: "single", slug, game: "pokemon", gameLabel: "Pokémon", set, name, number, variant, condition: "NM", language: "", price: 10 });
  const singles = [
    avulsa("pokemon-boss-s-orders-tg24-sp", "LORTG", "Boss's Orders", "TG24"),
    avulsa("pokemon-pikachu-vmax-tg29-tg30-tg29-foil-mp", "LORTG", "Pikachu VMAX", "TG29/TG30", "Foil"),
    avulsa("pokemon-axew-145-en-nm", "BLK", "Axew", "145"),
    avulsa("pokemon-leafeon-ex-006-131-006-foil-nm", "PRE", "Leafeon ex (#006/131)", "006", "Foil"),
    avulsa("pokemon-dusknoir-070-nm", "SFA", "Dusknoir", "070"),
  ];
  // Uma carta da LOR esgotada: era ela que aparecia como "esgotado".
  const gone = [avulsa("pokemon-giratina-v-130-en-nm", "LOR", "Giratina V", "130")];
  const catalog = { singles, sealed: [], accessories: [], soldOut: { singles: gone, sealed: [], accessories: [] } };
  const achou = (term) => searchCatalog(catalog, term).singles.map((s) => s.slug).sort();
  assert.deepEqual(achou("origem perdida"), ["pokemon-boss-s-orders-tg24-sp", "pokemon-pikachu-vmax-tg29-tg30-tg29-foil-mp"]);
  assert.deepEqual(searchCatalog(catalog, "origem perdida").soldOut, []);
  assert.deepEqual(achou("raio preto"), ["pokemon-axew-145-en-nm"]);
  assert.deepEqual(achou("evoluções prismáticas"), ["pokemon-leafeon-ex-006-131-006-foil-nm"]);
  assert.deepEqual(achou("prismatic evolutions"), ["pokemon-leafeon-ex-006-131-006-foil-nm"]);
  assert.deepEqual(achou("fábulas nebulosas"), ["pokemon-dusknoir-070-nm"]);
  // O inglês das outras segue achando.
  assert.deepEqual(achou("black bolt"), ["pokemon-axew-145-en-nm"]);
  // A PRE ganha o rótulo em inglês; o título segue em português.
  assert.equal(setLabel("pokemon", "PRE"), "PRE Prismatic Evolutions");
});
