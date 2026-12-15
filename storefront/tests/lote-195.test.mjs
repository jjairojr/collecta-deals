import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 195: Riftbound visível no site (G630 a G632). Casos do Designer em review/design.md,
// rodada de 14/12 "comprador de Riftbound no computador".
const { onePerGame } = await import("../lib/sort.ts");

const ler = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const nomes = (lista) => lista.map((p) => p.name);

test("G630: outros selados da home põem 1 de cada jogo, sem mudar quem já estava", () => {
  // A ordem de hoje: 4 One Piece na frente, a Radiance só depois.
  const hoje = [
    { game: "onepiece", name: "DP-12" },
    { game: "onepiece", name: "Box OP18" },
    { game: "onepiece", name: "Booster OP18" },
    { game: "onepiece", name: "Heroines" },
    { game: "onepiece", name: "Case OP18" },
    { game: "riftbound", name: "Box Radiance" },
    { game: "riftbound", name: "Vendetta" },
  ];
  assert.deepEqual(nomes(onePerGame(hoje, 4)), ["DP-12", "Box OP18", "Booster OP18", "Box Radiance"]);
  // Já com os dois jogos nos 4 primeiros, nada muda.
  const misto = [hoje[0], hoje[5], hoje[1], hoje[2], hoje[6]];
  assert.deepEqual(nomes(onePerGame(misto, 4)), ["DP-12", "Box Radiance", "Box OP18", "Booster OP18"]);
  // Um jogo só, ou menos de 4, fica como o slice de antes.
  assert.deepEqual(nomes(onePerGame(hoje.slice(0, 5), 4)), nomes(hoje.slice(0, 4)));
  assert.deepEqual(nomes(onePerGame(hoje.slice(4, 6), 4)), ["Case OP18", "Box Radiance"]);
  assert.deepEqual(onePerGame([], 4), []);
  // A home usa a regra só em "Outros selados": "Selados Pokémon" segue o slice.
  const home = ler("app/page.tsx");
  assert.match(home, /const otherSealed = onePerGame\(byFeatured\.filter\(\(s\) => s\.game !== "pokemon"\), 4\);/);
  assert.match(home, /const pokemonSealed = byFeatured\.filter\(\(s\) => s\.game === "pokemon"\)\.slice\(0, 8\);/);
});
