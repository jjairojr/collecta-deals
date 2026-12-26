import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1080: no JSON-LD da carta avulsa, a condição (NM, MP…) vira campo sempre e o idioma
// só entra quando o cadastro tem. O itemCondition segue o de sempre. Catálogo inventado.

const seo = await import("../lib/seo.ts");
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

const carta = (extra = {}) => ({
  kind: "single",
  slug: "pikachu-teste-001",
  sku: "TESTE-001",
  game: "pokemon",
  gameLabel: "Pokémon",
  name: "Pikachu Teste",
  set: "TST",
  number: "001",
  condition: "NM",
  language: "",
  price: 1000,
  qty: 1,
  ...extra,
});

const campos = (item) => seo.singleProductJsonLd(item, 0).additionalProperty;
const campo = (name, value) => ({ "@type": "PropertyValue", name, value });

test("G1080: a condição vira campo, sem idioma quando o cadastro não tem", () => {
  assert.deepEqual(campos(carta()), [campo("Condição", "NM")]);
  assert.deepEqual(campos(carta({ condition: "MP" })), [campo("Condição", "MP")]);
  assert.deepEqual(campos(carta({ condition: "  HP " })), [campo("Condição", "HP")]);
  // Sem o campo language (como no teste das avaliações), também sem idioma.
  const { language, ...semCampo } = carta({ condition: "SP" });
  assert.deepEqual(campos(semCampo), [campo("Condição", "SP")]);
});

test("G1080: o idioma entra só com o cadastro (campo ou marca JP da versão)", () => {
  assert.deepEqual(campos(carta({ language: "EN" })), [campo("Condição", "NM"), campo("Idioma", "EN")]);
  assert.deepEqual(campos(carta({ language: " Português " })), [campo("Condição", "NM"), campo("Idioma", "Português")]);
  assert.deepEqual(campos(carta({ variant: "Foil JP" })), [campo("Condição", "NM"), campo("Idioma", "Japonês")]);
  assert.deepEqual(campos(carta({ variant: "AR (JP)", condition: "MP" })), [campo("Condição", "MP"), campo("Idioma", "Japonês")]);
  assert.deepEqual(campos(carta({ language: "JP" })), [campo("Condição", "NM"), campo("Idioma", "Japonês")]);
  // Nada se deduz do nome, da coleção, do jogo nem de espaço em branco.
  for (const extra of [
    { variant: "Foil" },
    { name: "Pikachu JP Promo" },
    { set: "JP1" },
    { game: "onepiece", gameLabel: "One Piece" },
    { language: "   " },
  ]) {
    assert.deepEqual(campos(carta(extra)), [campo("Condição", "NM")], JSON.stringify(extra));
  }
});

test("G1080: na carta graduada a nota sai como Graduação, sem repetir a condição", () => {
  assert.deepEqual(campos(carta({ condition: "PSA 10", grade: "PSA 10" })), [campo("Graduação", "PSA 10")]);
  assert.deepEqual(
    campos(carta({ condition: "BGS 9.5", grade: "BGS 9.5", variant: "JP" })),
    [campo("Graduação", "BGS 9.5"), campo("Idioma", "Japonês")],
  );
});

test("G1080: sem condição nem idioma no cadastro, nenhum campo (nada de lista vazia)", () => {
  assert.equal(campos(carta({ condition: "" })), undefined);
  assert.equal(campos(carta({ condition: "  " })), undefined);
});

test("G1080: o itemCondition não muda, e o resto do Product fica igual", () => {
  for (const extra of [{}, { condition: "MP" }, { condition: "PSA 10", grade: "PSA 10" }, { variant: "Foil JP", language: "EN" }]) {
    const ld = seo.singleProductJsonLd(carta(extra), 0);
    assert.equal(ld.offers.itemCondition, "https://schema.org/UsedCondition", JSON.stringify(extra));
  }
  const ld = seo.singleProductJsonLd(carta({ condition: "MP", variant: "Foil JP" }), 0);
  // G1110: o nome limpo, sem o acabamento, com a coleção e o jogo.
  assert.equal(ld.name, "Pikachu Teste 001 JP – TST – Carta Pokémon");
  assert.equal(ld.description, "Carta Pikachu Teste (001) de Pokémon, set TST, versão Foil JP, condição MP.");
  assert.equal(ld.offers.price, "10.00");
});

test("G1080: a tela da carta não muda, e o catálogo segue sem idioma inventado", () => {
  // G1193: a esgotada passa também a versão à venda (isSimilarTo); o resto da chamada fica.
  assert.match(le("app/carta/[slug]/page.tsx"), /<JsonLd data=\{singleProductJsonLd\(item, freeShippingMinBRL, reviews, forSale\)\} \/>/);
  assert.match(le("lib/catalog.ts"), /language: "", \/\/ backend has no language field yet/);
  assert.match(le("lib/catalog.ts"), /const condition = it\.condition\?\.trim\(\) \|\| "NM";/);
});
