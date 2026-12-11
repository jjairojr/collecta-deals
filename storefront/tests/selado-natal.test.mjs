import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { inGameOrder } = await import("../lib/games.ts");

const item = (game, name, language) => ({ game, name, language, price: 1000 });
const pagina = readFileSync(new URL("../app/selado/page.tsx", import.meta.url), "utf8");

// A faixa de Natal leva a /selado: quem chega procura Pokémon.
test("Pokémon vem antes de One Piece, e dentro do jogo a ordem não muda", () => {
  const doServidor = [
    item("onepiece", "Booster Box OP18"),
    item("onepiece", "Deck ST-36"),
    item("pokemon", "Mini Lata"),
    item("pokemon", "Blister Triplo"),
    item("riftbound", "Booster Box Radiance"),
    item("jogo-novo", "Booster"),
  ];
  const antes = [...doServidor];
  assert.deepEqual(
    inGameOrder(doServidor).map((s) => s.name),
    ["Mini Lata", "Blister Triplo", "Booster Box OP18", "Deck ST-36", "Booster Box Radiance", "Booster"],
  );
  assert.deepEqual(doServidor, antes, "a lista do catálogo não pode mudar: outras páginas usam");
});

test("a lista, os botões de jogo e os dados do Google saem da mesma lista em ordem", () => {
  assert.match(pagina, /const sealed = inGameOrder\(catalog\.sealed\)/);
  assert.doesNotMatch(pagina, /catalog\.sealed(?!\))/);
});
