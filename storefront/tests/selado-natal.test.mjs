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

const { sealedShortcuts } = await import("../lib/sealed-guide.ts");

const TRINTA = [item("pokemon", "Mini Lata - Celebração de 30 Anos", "Português"), item("pokemon", "Combo de Pacotes - Celebração de 30 Anos", "Português")];
const BLISTERS = [item("pokemon", "Blister Triplo Megaevolução 6", "Português"), item("pokemon", "Blister Unitário Megaevolução 6", "Português")];
const ETBS = [item("pokemon", "Elite Trainer Box Pitch Black", "Inglês"), item("pokemon", "Coleção Treinador Avançado - Escarlate e Violeta 8.5", "Inglês")];

test("atalhos do alto: 30 anos, blisters e ETB, nos endereços que já existem", () => {
  assert.deepEqual(sealedShortcuts([...ETBS, ...BLISTERS, ...TRINTA]), [
    { label: "30 ANOS", href: "/selado/pokemon/celebracao-30-anos" },
    { label: "BLISTERS", href: "/selado/pokemon/blister" },
    { label: "ETB", href: "/selado/pokemon/elite-trainer-box" },
  ]);
});

test("atalho de página que não abre some sozinho", () => {
  assert.deepEqual(sealedShortcuts([...TRINTA, ...BLISTERS]).map((s) => s.label), ["30 ANOS", "BLISTERS"]);
  assert.deepEqual(sealedShortcuts([...TRINTA, ETBS[0]]).map((s) => s.label), ["30 ANOS"], "com 1 só a página não existe");
  assert.deepEqual(sealedShortcuts([]), []);
});

const { collectionOf, contentsOf, FORMAT_GUIDE, shelfBySlug } = await import("../lib/sealed-guide.ts");
const { productFaq } = await import("../lib/sealed-faq.ts");
const { sealedProductJsonLd } = await import("../lib/seo.ts");

// Nomes do cadastro: a etiqueta "(JAP)" já virou idioma.
const box = (cidade) => ({
  ...item("pokemon", `Box Coleção - Pokémon Center ${cidade}`, "Japonês"),
  slug: `pokemon-${cidade.toLowerCase()}-jp-nm`,
  sku: `sku-${cidade}`,
  gameLabel: "Pokémon",
});

for (const cidade of ["Hiroshima", "Tohoku"]) {
  test(`box ${cidade}: avisa que não traz booster na página, nas perguntas e nos dados do Google`, () => {
    const b = box(cidade);
    const texto = `Não traz pacotes de booster. Vem com 1 carta promocional foil do Pikachu de ${cidade}, 1 caixa para cartas, 64 sleeves e 1 deck case, em japonês.`;
    assert.equal(contentsOf(b), texto);
    assert.ok(productFaq(b, collectionOf(b)).some((f) => f.a === texto));
    assert.ok(sealedProductJsonLd(b).description.includes(`O que vem: ${texto}`));
  });
}

test("a box Fukuoka, que ninguém conferiu, continua sem texto", () => {
  assert.equal(contentsOf(box("Fukuoka")), undefined);
});

test("o guia e a página de Box de Coleção não prometem booster em toda box", () => {
  const guia = FORMAT_GUIDE.find((f) => f.label === "Box de coleção e kits").text;
  for (const texto of [guia, shelfBySlug("pokemon", "box-de-colecao").summary]) {
    assert.match(texto, /Nem toda box traz pacotes de booster/);
  }
});
