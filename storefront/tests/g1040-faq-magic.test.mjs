import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1040: o FAQ de sleeves diz que o tamanho standard serve em Magic, como a #516 já diz do sleeve.
const { ACCESSORY_CATEGORIES } = await import("../lib/accessory-guide.ts");

const sleeves = ACCESSORY_CATEGORIES.find((c) => c.slug === "sleeves");
const pokemon = sleeves.faq.find((f) => f.q === "Qual sleeve serve em carta de Pokémon?");

test("G1040: a resposta do FAQ de sleeve lista Magic entre os jogos do tamanho standard", () => {
  assert.ok(pokemon, "a pergunta do FAQ de sleeve");
  assert.equal(
    pokemon.a,
    "O tamanho standard, de cerca de 66 × 91 mm. Ele serve também em One Piece, Magic, Riftbound, Lorcana e Gundam, que usam carta do mesmo tamanho.",
  );
});

test("G1040: a outra pergunta do FAQ e a ordem das perguntas ficam iguais", () => {
  assert.deepEqual(
    sleeves.faq.map((f) => f.q),
    ["Qual sleeve serve em carta de Pokémon?", "Sleeve fosco ou transparente?"],
  );
  assert.ok(!sleeves.faq[1].a.includes("Magic"), sleeves.faq[1].a);
});

test("G1040: a página da categoria usa o FAQ da categoria", () => {
  const page = readFileSync(new URL("../app/acessorios/[categoria]/page.tsx", import.meta.url), "utf8");
  assert.match(page, /\.\.\.category\.faq,/);
});
