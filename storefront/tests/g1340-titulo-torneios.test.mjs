import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

// G1340: o título do Box Coleção de Torneios guarda "Coleção de Torneios", o nome oficial
// (pokemon.com) e o que a busca do Google usa. Sai o "Box". Nome, H1, JSON-LD e feed não mudam:
// só o título (sealedProductTitle) passa por aqui.
const { sealedProductTitle, TITLE_MAX } = await import("../lib/titles.ts");

const pokemon = (name) => ({ game: "pokemon", gameLabel: "Pokémon", name, headline: name, language: "Português" });
const titulo = (name) => sealedProductTitle(pokemon(name)).absolute;

test("G1340: Box Coleção de Torneios Mega Rayquaza ex guarda \"Coleção de Torneios\"", () => {
  const t = titulo("Box Coleção de Torneios - Mega Rayquaza ex");
  assert.equal(t, "Coleção de Torneios Mega Rayquaza ex (10 pacotes) | Collecta");
  assert.equal(t.length, 60);
  assert.ok(t.length <= TITLE_MAX);
});

test("G1340: sem acento no cadastro, a mesma regra", () => {
  assert.equal(titulo("Box Colecao de Torneios - Mega Rayquaza ex"), "Colecao de Torneios Mega Rayquaza ex (10 pacotes) | Collecta");
});

test("G1340: os outros Box Coleção ficam como hoje (Mega Forças e Premium Ditto)", () => {
  assert.equal(titulo("Box Coleção Mega Forças - Mega Darkrai"), "Box Mega Forças - Mega Darkrai (8 pacotes) | Collecta");
  assert.equal(titulo("Box Coleção Mega Forças - Mega Zeraora"), "Box Mega Forças - Mega Zeraora (8 pacotes) | Collecta");
  assert.equal(
    titulo("Box Coleção Premium - Celebração de 30 Anos - Ditto"),
    "Box Premium - Celebração de 30 Anos - Ditto | Collecta",
  );
});
