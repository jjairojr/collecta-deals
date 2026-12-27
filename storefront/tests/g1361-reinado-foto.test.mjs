import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

// G1361 (CEO 27/12): o Booster Avulso Reinado Delta está com a foto da caixa e não abre a linha
// "Boosters avulsos" da home. Sai só da linha, pelo slug; o cadastro e a busca não mudam. Tirar
// quando a foto certa entrar. Slug e nome do ar em 27/12; preços como no ar, os outros inventados.
const { searchCatalog } = await import("../lib/search.ts");
const { BOOSTERS_ROW_SKIP, boostersRow } = await import("../lib/boosters-row.ts");

const REINADO = "pokemon-pt-br-booster-avulso-megaevolucao-6-reinado-delta";
const selado = (slug, name, reais) => ({
  kind: "sealed", slug, sku: slug, game: "pokemon", gameLabel: "Pokémon", set: "", meta: "", language: "Português",
  qty: 2, name, price: Math.round(reais * 100), imageURL: `https://fotos.invalid/${slug}.jpg`,
});
const SELADOS = [
  selado(REINADO, "Booster Avulso - Megaevolução 6 - Reinado Delta", 10.9),
  selado("blister-reinado", "Blister Unitário - Megaevolução - Reinado Delta", 13.9),
  selado("booster-storm", "Booster Storm Emeralda", 22.9),
  selado("booster-radiance", "Booster Riftbound Radiance", 24.9),
  selado("booster-op18", "Booster OP18", 35),
];
const catalogo = (sealed) => ({
  singles: [], sealed, accessories: [], soldOut: { singles: [], sealed: [], accessories: [] },
  redirects: new Map(), games: [], navGames: [], live: false, freeShippingMinBRL: 0, freeShippingBooster: null,
  pixInSite: true, cardInSite: true,
});

test("G1361.8 o Reinado Delta com a foto da caixa não entra na linha; a busca segue com ele", () => {
  assert.deepEqual([...BOOSTERS_ROW_SKIP], [REINADO], "só ele, pelo slug do ar");
  const row = boostersRow(SELADOS, "2026-12-27T10:00").map((s) => s.slug);
  assert.deepEqual(row, ["blister-reinado", "booster-storm", "booster-radiance", "booster-op18"]);
  // "pacotinho" só acha pelo apelido da regra: o nome não tem a palavra.
  for (const termo of ["booster avulso", "pacotinho"]) {
    const busca = searchCatalog(catalogo(SELADOS), termo).sealed.map((s) => s.slug);
    assert.ok(busca.includes(REINADO), `a busca ${termo} segue achando o Reinado Delta`);
  }
});
