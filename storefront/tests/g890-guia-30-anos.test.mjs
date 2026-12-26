import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("G890: o guia dos 30 anos cita o Booster 30th Celebration (M6a) em japonês", () => {
  const guides = read("lib/guides.ts");
  const start = guides.indexOf('slug: "pokemon-30-anos-produtos"');
  const guide = guides.slice(start, guides.indexOf("slug:", start + 10));
  assert.ok(guide.includes("o Booster 30th Celebration (M6a) em japonês"));
  assert.ok(guide.includes("em português, inglês, japonês e chinês"));
  // O que vem no pacote é o mesmo texto com fonte da coleção (sealed-guide.ts, página oficial m6a).
  assert.ok(guide.includes("6 cartas, todas foil, com 1 Energia Básica garantida. A coleção tem 30 tipos de Pikachu foil."));
  assert.ok(read("lib/sealed-guide.ts").includes("todas foil, com 1 Energia Básica garantida. A coleção tem 30 tipos de Pikachu foil."));
  // O nome do produto e a busca de presente não mudam (ordem do CEO).
  assert.doesNotMatch(guide, /name:/);
});
