import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

// G1040: os textos do tamanho standard incluem Magic, como a #516 já diz do sleeve.
const { ACCESSORY_CATEGORIES } = await import("../lib/accessory-guide.ts");
const { guideBySlug } = await import("../lib/guides.ts");

const LISTA = "Pokémon, One Piece, Magic, Riftbound, Lorcana e Gundam";

test("G1040: Magic nos 3 textos do tamanho standard", () => {
  const sleeves = ACCESSORY_CATEGORIES.find((c) => c.slug === "sleeves");
  assert.ok(sleeves.summary.includes(`o padrão de ${LISTA}.`), sleeves.summary);
  const guia = guideBySlug("sleeves-qual-tamanho");
  assert.ok(guia, "o guia de tamanho de sleeve");
  assert.ok(guia.description.includes(`cartas de ${LISTA}, e para`), guia.description);
  assert.ok(guia.answer.startsWith(`Cartas de ${LISTA} têm o tamanho padrão`), guia.answer);
  assert.ok(guia.description.length <= 160, `${guia.description.length}`);
});
