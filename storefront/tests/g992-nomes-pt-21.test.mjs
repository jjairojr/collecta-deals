import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

// G992 (E405): mais 19 coleções Pokémon com o nome oficial em português (pokemon.com/br,
// lido em 23/12). As cartas são as em estoque no ar em 23/12; os títulos de hoje estão
// no comentário de cada caso.
const { cardTitle, TITLE_MAX } = await import("../lib/titles.ts");
const { setLabel, setTitleName } = await import("../lib/sets.ts");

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
