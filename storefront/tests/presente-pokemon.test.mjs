import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { guideBySlug, guidesFor, shelfProducts } = await import("../lib/guides.ts");

const { GIFT_GUIDE_SLUG } = await import("../lib/gift-pickup.ts");

const guia = guideBySlug(GIFT_GUIDE_SLUG);
const item = (name, price, extra = {}) => ({ game: "pokemon", name, language: "Português", price, ...extra });
const naPrateleira = (...itens) => shelfProducts(guia.shelf, itens, []).map((p) => p.name);

const ESPEON = item("Baralho Pré Construído - Baralho Batalha de Celebração de 30 Anos - Espeon ex", 9990);
const MINI_LATA = item("Mini Lata - Celebração de 30 Anos", 7990);

test("prateleira (G1246): selado de Pokémon em português até R$ 100, sem piso, do mais caro ao mais barato", () => {
  assert.deepEqual(naPrateleira(MINI_LATA, ESPEON), [ESPEON.name, MINI_LATA.name]);
  assert.deepEqual(
    naPrateleira(item("a 9,90", 990), item("a 60,00", 6000), item("a 100,00", 10000), item("a 100,01", 10001)),
    ["a 100,00", "a 60,00", "a 9,90"],
  );
  assert.deepEqual(
    naPrateleira({ ...ESPEON, game: "onepiece" }, { ...ESPEON, language: "Japonês" }, { ...ESPEON, language: undefined }),
    [],
  );
});

test("prateleira: ficam fora o baralho de Liga e o Desafio Estratégico", () => {
  assert.deepEqual(
    naPrateleira(
      item("Baralho Pré Construído - Baralho Batalha de Liga - Mega Lucario ex", 11990),
      item("Box Coleção - Desafio Estratégico - Pikachu", 9990),
    ),
    [],
  );
});

test("esgotado e pré-venda somem; sem produto a prateleira fica vazia", () => {
  assert.deepEqual(naPrateleira({ ...ESPEON, soldOut: true }, { ...MINI_LATA, shipsFrom: "2026-12-20" }), []);
  assert.deepEqual(naPrateleira(), []);
});

test("o texto não traz preço de produto nem promessa de prazo, de carta ou de escassez", () => {
  const { shelf, ...texto } = guia;
  const tudo = JSON.stringify(texto);
  // Só os limites das faixas, sem centavos (G1246: até R$ 50 e até R$ 100).
  assert.deepEqual([...new Set(tudo.match(/R\$ [\d.,]*\d/g))].sort(), ["R$ 100", "R$ 50"]);
  // Lote 272: "posta em até 2 dias úteis" é o prazo de postagem de /frete, não de entrega.
  assert.doesNotMatch(tudo, /(?<!posta )em até \d+ dias úteis|\d+ ?h(oras)?\b|últim[ao]s|poucas unidades|garanti|corre|mais rápid/i);
  // G1246: o ano todo, sem Natal e sem data.
  assert.doesNotMatch(tudo, /natal|\d{1,2}\/12/i);
  assert.equal(guia.christmasMeta, undefined);
  assert.equal(guia.question, undefined);
});

test("o guia aparece em /selado/pokemon", () => {
  assert.ok(guidesFor("pokemon").includes(guia));
});

test("atalho do alto de /selado: primeiro do grupo, e some se o guia não existir", () => {
  const pagina = readFileSync(new URL("../app/selado/page.tsx", import.meta.url), "utf8");
  assert.match(
    pagina,
    /= \[\s*\.\.\.\(gift \? \[\{ label: "PRESENTE POKEMON", href: guidePath\(gift\), wide: true \}\] : \[\]\),\s*\.\.\.sealedShortcuts\(sealed\)/,
  );
});

// O texto e as duas primeiras conferências vieram do lote 10 (tests/o-que-vem-30-anos.test.mjs).
test("Mini Lata: a página e o guia dizem que o preço é de 1 lata, sem prometer pacotes nem modelo", async () => {
  const { contentsOf } = await import("../lib/sealed-guide.ts");
  const texto = contentsOf(MINI_LATA);
  assert.equal(texto, "1 mini lata lacrada. A foto mostra o expositor; o preço é de 1 lata.");
  assert.doesNotMatch(texto, /pacote|modelo/i);
  assert.equal(contentsOf({ ...MINI_LATA, language: "Inglês" }), undefined);
  // G1246: o guia cita a mini lata na faixa até R$ 100, sem preço e sem prometer pacotes.
  const faixa = guia.sections.flatMap((s) => s.body).find((p) => p.lead === "Até R$ 100.").text;
  assert.match(faixa, /mini lata/);
  assert.doesNotMatch(faixa, /pacote|R\$/i);
});
