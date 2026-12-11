import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { guideBySlug, guidesFor, shelfProducts } = await import("../lib/guides.ts");

const guia = guideBySlug("presente-pokemon");
const item = (name, price, extra = {}) => ({ game: "pokemon", name, language: "Português", price, ...extra });
const naPrateleira = (...itens) => shelfProducts(guia.shelf, itens, []).map((p) => p.name);

const ESPEON = item("Baralho Pré Construído - Baralho Batalha de Celebração de 30 Anos - Espeon ex", 9990);
const MINI_LATA = item("Mini Lata - Celebração de 30 Anos", 7990);

test("prateleira: selado de Pokémon em português, acima de R$ 60 até R$ 125, do mais barato ao mais caro", () => {
  assert.deepEqual(naPrateleira(ESPEON, MINI_LATA), [MINI_LATA.name, ESPEON.name]);
  assert.deepEqual(
    naPrateleira(item("a 60,00", 6000), item("a 60,01", 6001), item("a 125,00", 12500), item("a 125,01", 12501)),
    ["a 60,01", "a 125,00"],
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
  // Só os limites das faixas, sem centavos.
  assert.deepEqual([...new Set(tudo.match(/R\$ [\d.,]*\d/g))].sort(), ["R$ 100", "R$ 125", "R$ 300", "R$ 60"]);
  assert.doesNotMatch(tudo, /em até \d+ dias úteis|\d+ ?h(oras)?\b|últim[ao]s|poucas unidades|garanti|corre|mais rápid/i);
});

test("presente para outra pessoa: o guia diz onde pôr o nome de quem recebe", () => {
  assert.match(JSON.stringify(guia.sections), /Presente para outra pessoa\? Escreva \\"aos cuidados de\\" e o nome dela/);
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
  const faixa = guia.sections.flatMap((s) => s.body).find((p) => p.lead === "De R$ 60 a R$ 125.").text;
  assert.match(faixa, /, 1 mini lata e .* A foto da Mini Lata mostra o expositor; o preço é de 1 lata\.$/);
  assert.doesNotMatch(faixa, /pacote/i);
});
