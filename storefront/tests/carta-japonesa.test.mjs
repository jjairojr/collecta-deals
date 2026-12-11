import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { JAPANESE_TOURNAMENT_NOTE, showsJapaneseNote } = await import("../lib/card-language.ts");
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("G405: linha de torneio só na carta Pokémon com a marca JP", () => {
  assert.equal(
    JAPANESE_TOURNAMENT_NOTE,
    "Para coleção. Não vale em torneio oficial no Brasil, onde se joga com cartas em português e inglês.",
  );
  assert.equal(showsJapaneseNote({ game: "pokemon", variant: "Foil JP" }), true);
  assert.equal(showsJapaneseNote({ game: "pokemon", variant: "AR (JP)" }), true);
  assert.equal(showsJapaneseNote({ game: "pokemon", variant: "JP" }), true);
  assert.equal(showsJapaneseNote({ game: "pokemon", variant: "Foil" }), false);
  assert.equal(showsJapaneseNote({ game: "pokemon" }), false);
  // Outros jogos ficam sem a linha até a regra deles ser confirmada.
  assert.equal(showsJapaneseNote({ game: "onepiece", variant: "Foil JP" }), false);
  assert.equal(showsJapaneseNote({ game: "riftbound", variant: "JP" }), false);
});

test("G405: a linha fica embaixo de · Japonês, fora do bloco de compra, com a medida do Designer", () => {
  const src = le("components/product/SingleDetailView.tsx");
  const japones = src.indexOf("· {JAPANESE}</strong>");
  const linha = src.indexOf('<p className="mt-1 text-sm leading-6 text-muted">{JAPANESE_TOURNAMENT_NOTE}</p>');
  const compra = src.indexOf("{item.soldOut ? (");
  assert.ok(japones > 0 && linha > japones && linha < compra, "linha entre o · Japonês e o bloco de compra (aparece também esgotada)");
  assert.match(src, /showsJapaneseNote\(item\) && \(/);
});
