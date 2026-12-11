import assert from "node:assert/strict";
import { test } from "node:test";
import { finds } from "../src/search.ts";

const blister = "(PT-BR) Blister Quádruplo Megaevolução 5 - Toxel 136638 SEALED Loja Exemplo Pokémon";

test("acento, maiúscula e ordem das palavras não atrapalham a busca", () => {
  for (const q of ["quadruplo", "QUÁDRUPLO", "blister toxel", "toxel  blister", "pokemon 136638", "megaevolucao", ""]) {
    assert.ok(finds(blister, q), q);
  }
  assert.ok(finds("Cafe", "café"));
  for (const q of ["triplo", "blister slowpoke"]) {
    assert.ok(!finds(blister, q), q);
  }
});

test("todo pedaço do texto que a busca de antes achava continua achando", () => {
  const text = blister.toLowerCase();
  for (let from = 0; from < text.length; from += 1) {
    for (let to = from + 1; to <= text.length; to += 1) {
      const q = text.slice(from, to).trim();
      assert.ok(finds(blister, q), q);
    }
  }
});
