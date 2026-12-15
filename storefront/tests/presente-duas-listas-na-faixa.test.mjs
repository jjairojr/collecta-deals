import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { GUIDES, guideBySlug } = await import("../lib/guides.ts");
const { shelfBySlug } = await import("../lib/sealed-guide.ts");

const paragrafos = (g) => g.sections.flatMap((s) => s.body).filter((p) => typeof p !== "string");

// Lote 208, G674: só combos de R$ 210 e R$ 270 apareciam nesta faixa.
test('"De R$ 125 a R$ 300" leva às boxes de coleção e aos combos, as duas listas que existem', () => {
  const faixa = paragrafos(guideBySlug("presente-pokemon")).find((p) => p.lead === "De R$ 125 a R$ 300.");
  assert.deepEqual(faixa.link, { label: "Ver as boxes de coleção", href: "/selado/pokemon/box-de-colecao" });
  assert.deepEqual(faixa.also, { label: "Ver os combos de pacotes", href: "/selado/pokemon/combo-de-pacotes" });
  for (const { href } of [faixa.link, faixa.also]) {
    assert.ok(shelfBySlug("pokemon", href.split("/").at(-1)), href);
  }
});

test("a página mostra o segundo link, e só esta faixa tem dois", () => {
  const pagina = readFileSync(new URL("../app/guia/[slug]/page.tsx", import.meta.url), "utf8");
  assert.match(pagina, /\{p\.also && \(\s+<>\s+\{" · "\}\s+<Link href=\{p\.also\.href\}/);
  assert.equal(GUIDES.flatMap(paragrafos).filter((p) => p.also).length, 1);
});
