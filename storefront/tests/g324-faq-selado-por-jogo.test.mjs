import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import "./hooks.mjs";

// G324: o FAQ de todo selado de One Piece e Riftbound falava de Copag e GEM Pack, que são de
// Pokémon. Agora essas duas respostas só aparecem em Pokémon e nas páginas de todos os jogos.
// Nos outros jogos fica a resposta do original sem as frases de Pokémon, e sai a dos idiomas.
const faq = await import("../lib/sealed-faq.ts");
const { SEALED_COLLECTIONS, SEALED_SHELVES } = await import("../lib/sealed-guide.ts");
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

const MIN = 300;
// O texto de Pokémon, letra por letra, igual ao da main.
const ORIGINAL_POKEMON =
  "Sim. Só vendemos produto oficial com lacre de fábrica. Os selados de Pokémon em português são os distribuídos pela Copag no Brasil, e os importados (inglês, japonês e chinês) chegam lacrados de origem. Cada caixa é conferida antes do envio.";
const IDIOMAS_POKEMON =
  "O jogo é o mesmo, muda o idioma impresso nas cartas e, às vezes, a linha de produtos: os GEM Pack, por exemplo, só existem em chinês. Português e inglês são os mais usados para jogar no Brasil; japonês e chinês são procurados por colecionadores.";
const POKEMON_SO = /Copag|GEM Pack|chin[eê]s/i;
const OUTROS = ["onepiece", "riftbound", "lorcana", "gundam"];

const selado = (game, extra = {}) => ({
  kind: "sealed",
  slug: `teste-${game}`,
  sku: `T-${game}`,
  game,
  gameLabel: game,
  name: `Booster de teste ${game}`,
  price: 2990,
  ...extra,
});
const texto = (items) => items.map((f) => `${f.q}\n${f.a}`).join("\n");

test("Pokémon e as páginas de todos os jogos ficam iguais, letra por letra", () => {
  assert.equal(faq.SEALED_ORIGINAL.a, ORIGINAL_POKEMON);
  assert.equal(faq.SEALED_LANGUAGES.a, IDIOMAS_POKEMON);
  const geral = faq.sealedGeneral(MIN);
  assert.deepEqual(
    geral.map((f) => f.q),
    [faq.SEALED_ORIGINAL.q, faq.SEALED_LANGUAGES.q, "Como é o envio dos selados?", "Como pagar?"],
  );
  assert.deepEqual(faq.sealedGeneral(MIN, "pokemon"), geral);
  assert.deepEqual(faq.productFaq(selado("pokemon"), undefined, MIN).slice(-4), geral);
  assert.equal(faq.sealedOriginal("pokemon"), faq.SEALED_ORIGINAL);
  assert.equal(faq.sealedOriginal(undefined), faq.SEALED_ORIGINAL);
});

test("selado de outro jogo: sem Copag, GEM Pack nem chinês, e sem a resposta dos idiomas", () => {
  for (const game of OUTROS) {
    for (const items of [faq.productFaq(selado(game), undefined, MIN), faq.sealedGeneral(MIN, game)]) {
      assert.doesNotMatch(texto(items), POKEMON_SO, game);
      assert.ok(!items.some((f) => f.q === faq.SEALED_LANGUAGES.q), `${game}: sem a pergunta dos idiomas`);
      const original = items.find((f) => f.q === faq.SEALED_ORIGINAL.q);
      assert.equal(original.a, "Sim. Só vendemos produto oficial com lacre de fábrica. Cada caixa é conferida antes do envio.");
      // O envio do servidor e o pagamento continuam.
      assert.deepEqual(items.slice(-2), [faq.sealedShipping(MIN), faq.SEALED_PAYMENT]);
    }
  }
});

test("a resposta dos outros jogos não afirma nada novo: cada frase já está na de Pokémon", () => {
  for (const frase of faq.SEALED_ORIGINAL_OTHER.a.split(/(?<=\.)\s+/)) {
    assert.ok(ORIGINAL_POKEMON.includes(frase), frase);
  }
});

test("coleção e prateleira usam a resposta do próprio jogo", () => {
  const jogos = new Set();
  for (const c of SEALED_COLLECTIONS) {
    const items = faq.collectionFaq(c, [selado(c.game)], MIN);
    const original = items.find((f) => f.q === faq.SEALED_ORIGINAL.q);
    assert.equal(original, c.game === "pokemon" ? faq.SEALED_ORIGINAL : faq.SEALED_ORIGINAL_OTHER, c.slug);
    if (c.game !== "pokemon") assert.doesNotMatch(texto(items), POKEMON_SO, c.slug);
    jogos.add(c.game);
  }
  assert.ok(jogos.has("pokemon") && jogos.has("onepiece") && jogos.has("riftbound"));
  for (const s of SEALED_SHELVES) {
    assert.equal(faq.sealedOriginal(s.game), s.game === "pokemon" ? faq.SEALED_ORIGINAL : faq.SEALED_ORIGINAL_OTHER, s.slug);
  }
});

test("as páginas passam o jogo, e o FAQ da página e o do Google saem da mesma lista", () => {
  assert.match(le("app/selado/[slug]/page.tsx"), /<FaqSection items=\{sealedGeneral\(freeShippingMinBRL, slug\)\} \/>/);
  assert.match(le("app/selado/[slug]/page.tsx"), /productFaq\(item, collection, freeShippingMinBRL\)/);
  const colecao = le("app/selado/[slug]/[colecao]/page.tsx");
  assert.match(colecao, /sealedOriginal\(found\.shelf\.game\)/);
  assert.doesNotMatch(colecao, /\bSEALED_ORIGINAL\b|\bSEALED_LANGUAGES\b/);
  // /selado e o llms-full são de todos os jogos: seguem sem jogo, com a resposta de sempre.
  assert.match(le("app/selado/page.tsx"), /sealedGeneral\(catalog\.freeShippingMinBRL\)/);
  assert.match(le("app/llms-full.txt/route.ts"), /sealedGeneral\(freeShippingMinBRL\)/);
  const secao = le("components/ui/FaqSection.tsx");
  assert.match(secao, /faqJsonLd\(items\)/);
  assert.match(secao, /items\.map\(/);
});
