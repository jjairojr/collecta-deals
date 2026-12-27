import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { GUIDES, guideBySlug } = await import("../lib/guides.ts");
const { shelfBySlug } = await import("../lib/sealed-guide.ts");

const paragrafos = (g) => g.sections.flatMap((s) => s.body).filter((p) => typeof p !== "string");

const { GIFT_GUIDE_SLUG } = await import("../lib/gift-pickup.ts");
const guia = guideBySlug(GIFT_GUIDE_SLUG);

// Lote 208, G674. G1246: a faixa de cima é "Acima de R$ 100", com as boxes e as ETBs.
test('"Acima de R$ 100" leva às boxes de coleção e às ETBs, duas listas que existem', () => {
  const faixa = paragrafos(guia).find((p) => p.lead === "Acima de R$ 100.");
  assert.deepEqual(faixa.link, { label: "Ver as boxes de coleção", href: "/selado/pokemon/box-de-colecao" });
  assert.deepEqual(faixa.also, { label: "Ver as ETBs", href: "/selado/pokemon/elite-trainer-box" });
  for (const { href } of [faixa.link, faixa.also]) {
    assert.ok(shelfBySlug("pokemon", href.split("/").at(-1)), href);
  }
});

test('"Quem coleciona" leva ao Pokémon japonês e ao guia do GEM Pack, que existem', () => {
  const p = paragrafos(guia).find((x) => x.lead === "Quem coleciona.");
  assert.deepEqual(p.link, { label: "Ver o Pokémon japonês", href: "/selado/pokemon/japones" });
  assert.deepEqual(p.also, { label: "O que é o GEM Pack", href: "/guia/gem-pack-pokemon-chines" });
  assert.ok(shelfBySlug("pokemon", "japones"));
  assert.ok(guideBySlug("gem-pack-pokemon-chines"));
});

test("a página mostra o segundo link, e só esses dois parágrafos têm dois", () => {
  const pagina = readFileSync(new URL("../app/guia/[slug]/page.tsx", import.meta.url), "utf8");
  assert.match(pagina, /\{p\.also && \(\s+<>\s+\{" · "\}\s+<Link href=\{p\.also\.href\}/);
  assert.deepEqual(
    GUIDES.flatMap(paragrafos).filter((p) => p.also).map((p) => p.lead),
    ["Quem coleciona.", "Acima de R$ 100."],
  );
});
