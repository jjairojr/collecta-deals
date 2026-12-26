import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

// G1222: o pacote avulso do GEM Pack (CHN) aparecia como "Caixa lacrada com 15/18 pacotes" em
// "O que vem" e no FAQ. Nomes como o catálogo entrega em 26/12/2026; o "(CHN)" fica no nome.
process.env.STOREFRONT_API = "https://teste.invalid";
process.env.STOREFRONT_TOKEN = "teste";

const { collectionOf, contentsOf } = await import("../lib/sealed-guide.ts");
const { productFaq } = await import("../lib/sealed-faq.ts");
const { sealedProductTitle } = await import("../lib/titles.ts");

const item = (name) => ({ game: "pokemon", gameLabel: "Pokémon", kind: "sealed", name, price: 1000, slug: "x" });
const PACOTE = "1 pacote com 4 cartas, todas foil, em chinês simplificado.";

test("G1222: o avulso Vol.2, 3, 4 e 7 diz 1 pacote, no O que vem e no FAQ", () => {
  for (const v of ["2", "3", "4", "7"]) {
    const s = item(`(CHN) Booster - Gem Pack Vol.${v}`);
    assert.equal(collectionOf(s)?.slug, "gem-pack", v);
    assert.equal(contentsOf(s), PACOTE, v);
    const faq = productFaq(s, collectionOf(s)).find((f) => f.q.startsWith("O que vem"));
    assert.ok(faq?.a.includes(PACOTE), `${v}: ${faq?.a}`);
    assert.doesNotMatch(faq.a, /caixa/i, v);
  }
});

test("G1222: as caixas ficam com o texto de hoje", () => {
  for (const [name, text] of [
    ["(CHN) Caixa de Booster - Gem Pack Vol.2", "Caixa lacrada com 15 pacotes de 4 cartas, todas foil (60 cartas), em chinês simplificado."],
    ["(CHN) Caixa de Booster - Gem Pack Vol.3", "Caixa lacrada com 18 pacotes de 4 cartas, todas foil (72 cartas), em chinês simplificado."],
    ["(CHN) Caixa de Booster - GEM Pack Vol.4", "Caixa lacrada com 18 pacotes de 4 cartas, todas foil (72 cartas), em chinês simplificado."],
    ["(CHN) Caixa de Booster - GEM Pack Vol.7", "Caixa lacrada com pacotes de 4 cartas, todas foil, em chinês simplificado."],
    ["(CHN) Caixa de Booster - GEM Pack Vol. 6", "Caixa lacrada com pacotes de 4 cartas, todas foil, em chinês simplificado."],
  ]) {
    assert.equal(contentsOf(item(name)), text, name);
  }
});

test("G1222: o Gem Badge segue com o texto dele", () => {
  assert.equal(
    contentsOf(item("(CHN) Gem Badge Vol. 2")),
    "3 pacotes de 4 cartas, um de cada GEM Pack (Vol.4, Vol.5 e Vol.6), e 1 broche sortido, entre 52 modelos. Cartas em chinês simplificado.",
  );
});

test("G1222: o título do avulso não ganha (1 pacote), porque o nome já diz Booster", () => {
  for (const v of ["2", "3", "4", "7"]) {
    assert.doesNotMatch(sealedProductTitle(item(`(CHN) Booster - Gem Pack Vol.${v}`)).absolute, /pacote/i, v);
  }
});
