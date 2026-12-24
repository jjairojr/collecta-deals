import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1018-L: SEO das páginas do E431. Regras em review/lotes/g1018-seo.md.
// Cartas do catálogo de teste da busca; nenhum número de preço fixo.
const busca = JSON.parse(readFileSync(new URL("./busca-catalogo.json", import.meta.url), "utf8"));

const { cardTitle, TITLE_MAX } = await import("../lib/titles.ts");
const { singleProductJsonLd } = await import("../lib/seo.ts");

const LABEL = { pokemon: "Pokémon", onepiece: "One Piece", riftbound: "Riftbound" };
const carta = (s) => ({ ...s, gameLabel: LABEL[s.game], price: 100, soldOut: false });
const singles = busca.singles.map(carta);
const graduadas = singles.filter((s) => s.grade);
const semNota = ({ grade, ...s }) => ({ ...s, condition: "NM" });

/* ── R1 · a carta graduada leva a nota no título e no nome do JSON-LD ───────── */

test("R1: a mesma carta com e sem nota tem títulos diferentes, e o da slab diz PSA 10", () => {
  assert.ok(graduadas.length >= 10, "o catálogo de teste tem slabs");
  for (const slab of graduadas) {
    const com = cardTitle(slab);
    const sem = cardTitle(semNota(slab));
    assert.notEqual(com, sem, slab.slug);
    assert.ok(com.includes(slab.grade), `${com} sem ${slab.grade}`);
    assert.ok(!sem.includes("PSA"), sem);
    assert.ok(com.length <= TITLE_MAX, `${com} (${com.length})`);
  }
  const blastoise = graduadas.find((s) => s.slug === "pokemon-blastoise-ex-200-special-illustration-rare-psa-10");
  assert.equal(cardTitle(blastoise), "Blastoise ex 200 PSA 10 – 151 – Pokémon | Collecta");
  assert.equal(cardTitle(semNota(blastoise)), "Blastoise ex 200 – 151 – Pokémon | Collecta");
});

test("R1: a nota nunca sai nos cortes; a variante sai antes", () => {
  const longa = { ...graduadas[0], name: "Charizard ex Nome Bem Comprido de Teste", variant: "Special Illustration Rare" };
  const t = cardTitle(longa);
  assert.ok(t.includes("PSA 10"), t);
  assert.ok(!t.includes("Special Illustration Rare"), t);
});

test("R1: a nota que já está no nome ou na variante não repete", () => {
  const noNome = { ...graduadas[0], name: "Charizard ex (PSA 10)" };
  assert.equal(cardTitle(noNome).split("PSA 10").length - 1, 1, cardTitle(noNome));
  assert.equal(singleProductJsonLd(noNome).name.split("PSA 10").length - 1, 1);
  const naVariante = { ...graduadas[0], variant: "PSA 10" };
  assert.equal(cardTitle(naVariante).split("PSA 10").length - 1, 1, cardTitle(naVariante));
});

test("R1: o Product.name da slab leva a nota; Graduação e UsedCondition ficam", () => {
  for (const slab of graduadas) {
    const ld = singleProductJsonLd(slab);
    assert.ok(ld.name.endsWith(` ${slab.grade}`), ld.name);
    assert.deepEqual(ld.additionalProperty, [{ "@type": "PropertyValue", name: "Graduação", value: slab.grade }]);
    assert.equal(ld.offers.itemCondition, "https://schema.org/UsedCondition");
    assert.ok(!singleProductJsonLd(semNota(slab)).name.includes(slab.grade));
  }
});

test("R1: carta sem nota tem título e Product.name iguais aos da main 56ecd5f4", () => {
  // Saída da main 56ecd5f4 para estas cartas do catálogo de teste.
  const MAIN = [
    ["riftbound-sacred-protector-129-nm", "Sacred Protector 129 – Vendetta – Riftbound | Collecta", "Sacred Protector 129"],
    ["onepiece-usopp-alternate-art-op17-080-aa-alternate-art-nm", "Usopp OP17-080-AA – One Piece", "Usopp (Alternate Art) OP17-080-AA Alternate Art"],
    ["pokemon-zapdos-30th-celebration-jp-108-103-foil-jp-nm", "Zapdos 108/103 JP – 30th Celebration – Pokémon | Collecta", "Zapdos (30th Celebration JP) 108/103 Foil JP"],
  ];
  for (const [slug, title, name] of MAIN) {
    const s = singles.find((x) => x.slug === slug);
    assert.equal(cardTitle(s), title);
    assert.equal(singleProductJsonLd(s).name, name);
  }
  for (const s of singles.filter((x) => !x.grade)) {
    assert.ok(!/\b(PSA|BGS|CGC|SGC|TAG) \d/.test(cardTitle(s)), cardTitle(s));
  }
});

test("R1: o h1 da carta não muda neste commit (espera o Designer)", () => {
  const view = readFileSync(new URL("../components/product/SingleDetailView.tsx", import.meta.url), "utf8");
  assert.ok(!view.includes("gradeTag"));
});
