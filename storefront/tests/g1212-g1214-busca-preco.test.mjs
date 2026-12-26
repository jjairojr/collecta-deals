import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { searchCatalog } = await import("../lib/search.ts");

// G1212 e G1214 (Explorer, rodada "selados na busca", 26/12): os termos da busca do site,
// como o cliente digita, nos 5 selados à venda naquele dia. Catálogo de busca.test.mjs mais
// o Deck Inicial ST-38 e o Booster Riftbound Radiance, que entraram depois (nomes do site no
// ar em 26/12). O booster traz "Riftbound" no nome, e é dele que a correção de "rifbound" sai.
const raw = JSON.parse(readFileSync(new URL("./busca-catalogo.json", import.meta.url), "utf8"));
const ST38 = {
  slug: "onepiece-ing-deck-inicial-st-38-baroque-works-en-nm",
  game: "onepiece",
  name: "Deck Inicial - ST-38 - Baroque Works",
  language: "Inglês",
};
const RADIANCE_PACK = { slug: "riftbound-booster-riftbound-radiance", game: "riftbound", name: "Booster Riftbound Radiance" };
const CATALOG = {
  singles: raw.singles.map((s) => ({ kind: "single", set: "", language: "", ...s })),
  sealed: [...raw.sealed, ST38, RADIANCE_PACK].map((s) => ({ kind: "sealed", set: "", ...s })),
  accessories: raw.accessories.map((s) => ({ kind: "accessory", game: "acessorios", set: "", ...s })),
  soldOut: { singles: [], sealed: [], accessories: [] },
};

const find = (term, options) => searchCatalog(CATALOG, term, options);
const first = (term) => find(term).sealed[0]?.slug;

const OP18 = "onepiece-booster-box-one-piece-op18-the-dominance-of-god";
const REINADO = "pokemon-pt-br-caixa-de-booster-megaevolucao-6-reinado-delta-lacrado";
const ETB = "pokemon-etb-prismatic-evolution";
const RADIANCE = "riftbound-booster-box-radiance";

// q1 a q10 de review/screens/rodada-2612-selados/LEIA.md, e o selado que cada um pede.
const EXPLORER = {
  "bosster box op18 dominace of god": OP18,
  "booster box op18 preço": OP18,
  "deck st 38 baroke works": ST38.slug,
  "st38 baroque works preço": ST38.slug,
  "booster box renado delta": REINADO,
  "caixa booster reinado delta preço": REINADO,
  "etb evolucoes prismaticas": ETB,
  "etb evoluções prismáticas preço": ETB,
  "rifbound radiance box": RADIANCE,
  "riftbound radiance booster box preço": RADIANCE,
};

for (const [term, slug] of Object.entries(EXPLORER)) {
  test(`G1212/G1214: "${term}" acha o selado primeiro`, () => {
    const r = find(term);
    assert.ok(r.total > 0, `"${term}" deu "Não achamos"`);
    assert.equal(first(term), slug);
  });
}

// G1212: "preço", "preco", "valor" e "quanto custa" são como o cliente pergunta, não parte do
// nome. Saem só quando o termo inteiro não acha nada.
test('G1212: "preco", "valor" e "quanto custa" junto do nome acham o mesmo que sem eles', () => {
  for (const [term, bare] of [
    ["reinado delta preco", "reinado delta"],
    ["box op18 preço", "box op18"],
    ["box op18 precos", "box op18"],
    ["Booster Box OP18 - Preço", "booster box op18"],
    ["valor booster box radiance", "booster box radiance"],
    ["quanto custa a etb evoluções prismáticas", "etb evoluções prismáticas"],
    ["qual o preço da booster box op18", "booster box op18"],
  ]) {
    assert.deepEqual(
      find(term).sealed.map((s) => s.slug),
      find(bare).sealed.map((s) => s.slug),
      term,
    );
    assert.deepEqual(find(term).parts, [], `${term}: sem a sugestão "busque só uma parte"`);
  }
});

test('G1212: "preço" sem nome de produto segue como antes', () => {
  // A palavra sozinha não vira busca vazia nem lista a loja inteira.
  assert.deepEqual(
    find("preço").sealed.map((s) => s.slug),
    find("preco").sealed.map((s) => s.slug),
  );
  assert.equal(find("quanto custa").total, 0);
  // Palavra de preço não vira nome parecido: "quanto" não é Kanto.
  assert.equal(find("quanto").total, 0);
  assert.equal(find("quanto").corrected, undefined);
});

test("G1212: a busca exata (?exato=1) também ignora a palavra de preço", () => {
  assert.equal(find("box op18 preço", { exact: true }).sealed[0]?.slug, OP18);
});

test('G1214: "baroke" vira "baroque" e mostra a correção', () => {
  const r = find("deck st 38 baroke works");
  assert.equal(r.corrected, "deck st 38 baroque works");
  assert.equal(r.sealed[0]?.slug, ST38.slug);
});

test('G1214: "baroke" com "preço" acha o deck', () => {
  assert.equal(first("deck st 38 baroke works preço"), ST38.slug);
});

test('G1214: "k" no lugar de "qu" só corrige palavra que o site não conhece', () => {
  // "Baroque" escrito certo não passa pela correção.
  assert.equal(find("baroque works").corrected, undefined);
  // Palavra inventada segue sem resultado.
  assert.equal(find("deck st 38 xyzkq works").total, 0);
});
