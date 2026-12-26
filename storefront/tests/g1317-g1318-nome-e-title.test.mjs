import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1317: as 5 ETB em inglês dizem "(Inglês)" no nome e no H1 e "Inglês" no title.
// G1300 e G1318: o booster avulso de 30 Anos japonês diz "avulso (1 pacote)" e M6a.
// G1301: feed e llms usam o nome curto do title. G1321: o que vem nas 5 ETB em inglês.
// O catálogo é o recorte público do lote 168a, sem dado de cliente.
process.env.STOREFRONT_API = "https://teste.invalid";
process.env.STOREFRONT_TOKEN = "teste";

const { SEALED_RENAME, renamedSealed, renamedSealedTitle } = await import("../lib/sealed-names.ts");
const { sealedProductTitle, sealedShortName } = await import("../lib/titles.ts");
const { kitBaseName, kitName } = await import("../lib/cart-lines.ts");
const { loadCatalog } = await import("../lib/catalog.ts");
const { llmsLines } = await import("../lib/llms.ts");
const { contentsOf } = await import("../lib/sealed-guide.ts");

const base = JSON.parse(readFileSync(new URL("./catalogo-168a.json", import.meta.url), "utf8"));
const usar = (dados) => {
  globalThis.fetch = async () => Response.json(dados);
};
const ETBS = [
  "pokemon-etb-prismatic-evolution",
  "pokemon-ing-colecao-treinador-avancado-megaevolucao-2-fogo-fantasmagorico-pokemon-center",
  "pokemon-ing-colecao-treinador-avancado-megaevolucao-2-5-herois-excelsos-pokemon-center",
  "pokemon-etb-30-anos-ing",
  "pokemon-etb-30th-pokemon-center",
];
const BOOSTER_30_JP = "pokemon-30th-booster-jp";

test("G1317/G1318: cada title fixo cabe em 60 e termina com a marca", () => {
  assert.deepEqual(Object.keys(SEALED_RENAME).sort(), [...ETBS, BOOSTER_30_JP].sort());
  for (const [slug, r] of Object.entries(SEALED_RENAME)) {
    assert.ok(r.title.length <= 60, `${slug}: ${r.title.length}`);
    assert.ok(r.title.endsWith(" | Collecta"), slug);
    assert.notEqual(r.from, r.to, slug);
  }
});

test("G1317: as 5 ETB só ganham \"(Inglês)\" no fim do nome e \"Inglês\" no title", () => {
  for (const slug of ETBS) {
    const r = SEALED_RENAME[slug];
    assert.equal(r.to, `${r.from} (Inglês)`, slug);
    assert.match(r.title, /^ETB .* Inglês( \(9 pacotes\))? \| Collecta$/, slug);
  }
});

test("G1300/G1318: o booster de 30 Anos japonês diz avulso, 1 pacote e M6a", () => {
  const r = SEALED_RENAME[BOOSTER_30_JP];
  assert.equal(r.to, "Booster coleção de 30 Anos Japonês avulso (1 pacote)");
  assert.equal(r.title, "Booster Pokémon 30 Anos Japonês avulso (M6a) | Collecta");
});

test("o nome só troca quando o cadastro tem o nome esperado", () => {
  const r = SEALED_RENAME[BOOSTER_30_JP];
  assert.equal(renamedSealed(BOOSTER_30_JP, r.from), r.to);
  assert.equal(renamedSealed(BOOSTER_30_JP, `${r.from} Novo`), undefined);
  assert.equal(renamedSealed("outro-slug", r.from), undefined);
  // O title fixo vem só junto com o nome novo.
  assert.equal(renamedSealedTitle(BOOSTER_30_JP, r.to), r.title);
  assert.equal(renamedSealedTitle(BOOSTER_30_JP, r.from), undefined);
  assert.equal(renamedSealedTitle(undefined, r.to), undefined);
});

test("loadCatalog entrega nome, headline e title novos; o endereço não muda", async () => {
  usar(base);
  const { sealed } = await loadCatalog();
  for (const [slug, r] of Object.entries(SEALED_RENAME)) {
    const item = sealed.find((s) => s.slug === slug);
    assert.ok(item, slug);
    assert.equal(item.name, r.to, slug);
    assert.ok(item.headline?.includes(r.to), slug);
    assert.equal(sealedProductTitle(item).absolute, r.title, slug);
  }
  // Os outros selados ficam com o nome de antes.
  const antes = new Map(base.items.map((i) => [i.slug, i]));
  for (const s of sealed.filter((s) => !SEALED_RENAME[s.slug])) {
    assert.ok(!s.name.endsWith(" (Inglês)"), s.slug);
    assert.ok(antes.has(s.slug), s.slug);
  }
});

test("esgotado também troca o nome", async () => {
  const slug = "pokemon-etb-30-anos-ing";
  const item = base.items.find((i) => i.slug === slug);
  usar({ ...base, items: base.items.filter((i) => i.slug !== slug), soldOut: [{ ...item, qty: 0 }] });
  const { soldOut } = await loadCatalog();
  const esgotado = soldOut.sealed.find((s) => s.slug === slug);
  assert.equal(esgotado?.name, SEALED_RENAME[slug].to);
  assert.equal(esgotado?.soldOut, true);
});

test("G1318: o kit de 6 não diz \"1 pacote\"", () => {
  const nome = SEALED_RENAME[BOOSTER_30_JP].to;
  assert.equal(kitBaseName(nome), "Booster coleção de 30 Anos Japonês");
  assert.ok(!kitName(nome, 6).includes("1 pacote"));
  assert.ok(kitName(nome, 6).startsWith("Booster coleção de 30 Anos Japonês · "));
  // Nome sem "avulso (1 pacote)" fica igual.
  assert.equal(kitBaseName("Booster Box Radiance"), "Booster Box Radiance");
});

test("G1301: o nome curto é o title sem a marca e sem o jogo", () => {
  const prism = { slug: ETBS[0], game: "pokemon", gameLabel: "Pokémon", name: SEALED_RENAME[ETBS[0]].to };
  assert.equal(sealedShortName(prism), "ETB Evoluções Prismáticas Inglês (9 pacotes)");
  const jp = { slug: BOOSTER_30_JP, game: "pokemon", gameLabel: "Pokémon", name: SEALED_RENAME[BOOSTER_30_JP].to };
  assert.equal(sealedShortName(jp), "Booster Pokémon 30 Anos Japonês avulso (M6a)");
  for (const s of [prism, jp]) {
    assert.ok(!sealedShortName(s).includes("| Collecta"));
    assert.ok(!sealedShortName(s).endsWith(" · Pokémon"));
  }
});

test("G1301: o llms usa o nome curto dos selados", async () => {
  usar(base);
  const catalog = await loadCatalog();
  const texto = llmsLines(catalog).join("\n");
  assert.ok(texto.includes("ETB Evoluções Prismáticas Inglês (9 pacotes)"));
  assert.ok(texto.includes("Booster Pokémon 30 Anos Japonês avulso (M6a)"));
});

test("G1321: a ETB Prismáticas traz a lista oficial do pokemon.com, com o código do TCG Live", () => {
  const prism = { game: "pokemon", kind: "sealed", name: SEALED_RENAME[ETBS[0]].to, language: "Inglês", price: 1000 };
  const texto = contentsOf(prism);
  assert.equal(
    texto,
    "9 pacotes de booster Scarlet & Violet—Prismatic Evolutions, 1 carta promo full-art foil do Eevee, 65 sleeves (protetores) com Eevee como Pokémon Tera Estelar, 45 cartas de Energia, 1 guia do jogador, 6 dados de contador de dano, 1 dado de cara ou coroa, 2 marcadores de condição de plástico, 1 caixa com 4 divisórias e 1 código do Pokémon TCG Live.",
  );
  // A Prismáticas Pokémon Center não foi conferida e segue sem texto.
  const prismPc = "Coleção Treinador Avançado - Escarlate e Violeta 8.5 - Evoluções Prismáticas - Pokémon Center";
  assert.equal(contentsOf({ ...prism, name: prismPc }), undefined);
});

// G1321 nas outras 4 ETB em inglês: a lista oficial de cada página da pokemon.com, lida em
// 26/12/2026 (explorer.md "Rodada 26/12 G1317 parte 2"), com o código do TCG Live (CEO 26/12).
const OFICIAL = {
  "pokemon-ing-colecao-treinador-avancado-megaevolucao-2-fogo-fantasmagorico-pokemon-center":
    "11 pacotes de booster Mega Evolution—Phantasmal Flames, 1 carta promo full-art foil do Charcadet com o logo da Pokémon Center, 1 carta promo full-art foil do Charcadet, 65 sleeves (protetores), 40 cartas de Energia, 1 guia do jogador, 6 dados de contador de dano, 1 dado de cara ou coroa, 1 moeda de plástico, 1 caixa com 6 divisórias e 1 código do Pokémon TCG Live.",
  "pokemon-ing-colecao-treinador-avancado-megaevolucao-2-5-herois-excelsos-pokemon-center":
    "11 pacotes de booster Mega Evolution—Ascended Heroes, 1 carta promo full-art foil do Zekrom de N com o logo da Pokémon Center, 1 carta promo full-art foil do Zekrom de N, 65 sleeves (protetores), 40 cartas de Energia, 1 guia do jogador, 6 dados de contador de dano, 1 dado de cara ou coroa, 1 moeda de plástico, 1 caixa com 6 divisórias e 1 código do Pokémon TCG Live.",
  "pokemon-etb-30-anos-ing":
    "9 pacotes de booster 30th Celebration, 1 carta promo full-art com uma ilustração de 30 Nidorinas, 16 cartas de Energia Básica foil, 65 sleeves (protetores), 1 guia do jogador, 6 dados de contador de dano, 1 dado de cara ou coroa, 1 moeda de plástico, 1 caixa com 6 divisórias e 1 código do Pokémon TCG Live.",
  "pokemon-etb-30th-pokemon-center":
    "11 pacotes de booster 30th Celebration, 1 carta promo full-art foil da Nidorina com o logo da Pokémon Center, 1 carta promo full-art foil da Nidorina, 16 cartas de Energia Básica foil, 65 sleeves (protetores), 1 guia do jogador, 6 dados de contador de dano, 1 dado de cara ou coroa, 1 moeda de plástico, 1 caixa com 6 divisórias e 1 código do Pokémon TCG Live.",
};

test("G1321: as outras 4 ETB em inglês trazem a lista oficial, com o nome do cadastro e o novo", () => {
  assert.deepEqual(Object.keys(OFICIAL).sort(), ETBS.slice(1).sort());
  for (const [slug, texto] of Object.entries(OFICIAL)) {
    for (const name of [SEALED_RENAME[slug].from, SEALED_RENAME[slug].to]) {
      assert.equal(contentsOf({ game: "pokemon", kind: "sealed", name, language: "Inglês", price: 1000 }), texto, name);
    }
    // O código do TCG Live só como na pokemon.com, sem prometer mais.
    assert.equal(texto.match(/TCG Live/g).length, 1, slug);
    assert.ok(texto.endsWith(" e 1 código do Pokémon TCG Live."), slug);
    assert.doesNotMatch(texto, /cartas cada|ilustra[cç][aã]o nova|exclusiv|garantid/i, slug);
  }
});

test("G1321: o title fixo da G1317 não muda com os pacotes novos", () => {
  for (const slug of ETBS) {
    const r = SEALED_RENAME[slug];
    const s = { slug, game: "pokemon", gameLabel: "Pokémon", name: r.to, language: "Inglês" };
    assert.equal(sealedProductTitle(s).absolute, r.title, slug);
  }
});
