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

const { LANGUAGE_FILTER, languageKey } = await import("../lib/card-language.ts");

test("G406: filtro IDIOMA com Japonês e Outros, pela marca JP do cadastro", () => {
  assert.deepEqual(
    LANGUAGE_FILTER.map((o) => [o.value, o.label]),
    [["JP", "Japonês"], ["outros", "Outros"]],
  );
  assert.equal(languageKey({ variant: "Foil JP" }), "JP");
  assert.equal(languageKey({ variant: "AR (JP)" }), "JP");
  assert.equal(languageKey({ variant: "Foil" }), "outros");
  assert.equal(languageKey({}), "outros");
  // Nome com JP não conta: só a versão do cadastro.
  assert.equal(languageKey({ variant: "", name: "JP Promo" }), "outros");
});

test("G406: a lista filtra pela chave, sem deixar passar carta sem idioma", () => {
  const src = le("components/singles/SinglesBrowse.tsx");
  assert.match(src, /if \(idioma\.length && !idioma\.includes\(languageKey\(c\)\)\) return false;/);
  assert.doesNotMatch(src, /\["EN", "JP", "PT"\]/);
  assert.match(src, /LANGUAGE_FILTER\.map\(\(\{ value: o, label \}\)/);
  // O cartão e a página não ganham selo novo: o idioma da carta segue vazio no catálogo.
  assert.match(le("lib/catalog.ts"), /language: "",/);
});
