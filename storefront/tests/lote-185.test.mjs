import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 185 (G596): número/total no título, no h1, no JSON-LD e na trilha da carta Pokémon.
// Regra e exemplos do Designer em review/design.md, seção "Lote 185". Tabela do Explorer em
// review/totais-colecoes.md.

const { cardHeading, cardTitle, cleanCard, TITLE_MAX } = await import("../lib/titles.ts");
const { numberWithTotal, SET_TOTAL_COUNT, setTotal } = await import("../lib/card-totals.ts");
const { singleProductJsonLd } = await import("../lib/seo.ts");

const ler = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

const pk = (fields) => ({ game: "pokemon", gameLabel: "Pokémon", variant: "", ...fields });

const klinklang = pk({ slug: "pokemon-klinklang-141-nm", name: "Klinklang", number: "141", set: "BLK" });
const pidgey = pk({ slug: "pokemon-pidgey-118-foil-jp-nm", name: "Pidgey", number: "118", set: "SV3", variant: "Foil JP" });
const sylveon = pk({ slug: "pokemon-sylveon-gx-140-nm", name: "Sylveon-GX", number: "140", set: "GRI" });
const leafeon = pk({ slug: "pokemon-leafeon-ex-006-131-006-foil-nm", name: "Leafeon ex (#006/131)", number: "006", set: "PRE", variant: "Foil" });
const darkrai = pk({
  slug: "pokemon-darkrai-cresselia-legend-top-99-102-99-foil-nm",
  name: "Darkrai & Cresselia LEGEND (Top) (#99/102)",
  number: "99",
  set: "30C",
  variant: "Foil",
});
const braixen = pk({ slug: "pokemon-braixen-tg01-en-nm", name: "Braixen", number: "TG01", set: "SITTG", variant: "EN" });
const charcadet = pk({ slug: "pokemon-charcadet-022-022-foil-nm", name: "Charcadet (#022)", number: "022", set: "MEP", variant: "Foil" });
const zekrom = pk({ slug: "pokemon-zekrom-ex-161jp-foil-jp-nm", name: "Zekrom ex", number: "161JP", set: "SV11B", variant: "Foil JP" });
const zoroark = pk({ slug: "pokemon-slab-psa10-zoroark-ex-175-159-nm", name: "N's Zoroark ex", number: "117", set: "SV9", variant: "Super Rare JP" });
const carmine = pk({ slug: "pokemon-carmine-204-nm", name: "Carmine", number: "204", set: "TWM" });
const dialga = pk({ slug: "pokemon-origin-forme-dialga-vstar-198-en-nm", name: "Origin Forme Dialga-VSTAR", number: "198", set: "ASR", variant: "EN" });

test("a tabela tem as 61 coleções do Explorer, com o total impresso e sem diferença de maiúscula", () => {
  assert.equal(SET_TOTAL_COUNT, 61);
  // Os 4 em que o texto do pokemon.com erra: vale o impresso na carta.
  assert.equal(setTotal("pokemon", "SCR").total, "142");
  assert.equal(setTotal("pokemon", "CRI").total, "086");
  assert.equal(setTotal("pokemon", "PBL").total, "084");
  assert.equal(setTotal("pokemon", "OBF").total, "197");
  assert.deepEqual(setTotal("pokemon", "s12a"), setTotal("pokemon", "S12A"));
  assert.equal(setTotal("pokemon", "30th Celebration (Japanese)").total, "103");
  assert.equal(setTotal("onepiece", "BLK"), undefined);
});

test("número com total: zeros como na carta, e número maior que o total continua valendo", () => {
  assert.equal(cleanCard(klinklang).number, "141/086");
  assert.equal(numberWithTotal("pokemon", "SV1", "6"), "006/198");
  assert.equal(numberWithTotal("pokemon", "HIF", "1"), "1/68");
  assert.equal(numberWithTotal("pokemon", "HIF", "001"), "1/68");
  assert.equal(cleanCard(sylveon).number, "140/145");
  assert.equal(cleanCard(pidgey).number, "118/108");
  assert.equal(cleanCard(carmine).number, "204/167");
  assert.equal(cleanCard(dialga).number, "198/189");
});

test("o total do nome vence a tabela: nunca soma nem troca", () => {
  assert.equal(cleanCard(leafeon).number, "006/131");
  assert.equal(cleanCard(darkrai).number, "99/102");
});

test("sem total: promo, Trainer Gallery, número com letra e a exceção do Zoroark", () => {
  assert.equal(cleanCard(charcadet).number, "022");
  assert.equal(cleanCard(braixen).number, "TG01");
  assert.equal(cleanCard(zekrom).number, "161JP");
  assert.equal(cleanCard(zoroark).number, "117");
  assert.equal(numberWithTotal("pokemon", "HIF", "SV93"), "SV93");
});

test("carta japonesa numa coleção inglesa fica sem total; na coleção japonesa, ganha", () => {
  const aegislash = pk({ slug: "pokemon-aegislash-210-foil-jp-nm", name: "Aegislash", number: "210", set: "PAR", variant: "Foil JP" });
  assert.equal(cleanCard(aegislash).number, "210");
  assert.equal(cardTitle(aegislash), "Aegislash 210 Foil JP – Paradox Rift – Pokémon | Collecta");
  assert.equal(numberWithTotal("pokemon", "PAR", "210", { japanese: true }), "210");
  assert.equal(numberWithTotal("pokemon", "PAR", "210"), "210/182");
  assert.equal(numberWithTotal("pokemon", "SV3", "118", { japanese: true }), "118/108");
});

test("One Piece e Riftbound não ganham total", () => {
  const op = { game: "onepiece", gameLabel: "One Piece", name: "Miss.Valentine(Mikita)", number: "OP14-087", set: "OP14", variant: "Normal" };
  const rift = { game: "riftbound", gameLabel: "Riftbound", name: "Ivern, Nurturer", number: "051/219", set: "UNL", variant: "Foil" };
  assert.equal(cleanCard(op).number, "OP14-087");
  assert.equal(cleanCard(rift).number, "051/219");
});

test("títulos dos exemplos: total sempre fica e nenhum passa de 60", () => {
  const esperado = new Map([
    [klinklang, "Klinklang 141/086 – Black Bolt – Pokémon | Collecta"],
    [carmine, "Carmine 204/167 – Twilight Masquerade – Pokémon | Collecta"],
    [sylveon, "Sylveon-GX 140/145 – Guardiões Ascendentes – Pokémon"],
    [pidgey, "Pidgey 118/108 Foil JP – SV3 – Pokémon | Collecta"],
    [dialga, "Origin Forme Dialga-VSTAR 198/189 – ASR – Pokémon"],
    [leafeon, "Leafeon ex 006/131 Foil – PRE – Pokémon | Collecta"],
    [braixen, "Braixen TG01 – SITTG – Pokémon"],
  ]);
  for (const [item, title] of esperado) {
    assert.equal(cardTitle(item), title);
  }
  for (const item of [klinklang, carmine, sylveon, pidgey, dialga, leafeon, darkrai, braixen, charcadet, zoroark]) {
    assert.ok(cardTitle(item).length <= TITLE_MAX, cardTitle(item));
  }
});

test("h1 com o número/total; o idioma segue na linha de baixo, como no #269", () => {
  assert.equal(cardHeading(klinklang), "Klinklang 141/086");
  assert.equal(cardHeading(pidgey), "Pidgey 118/108 Foil");
  assert.equal(cardHeading(leafeon), "Leafeon ex 006/131 Foil");
  assert.equal(cardHeading(darkrai), "Darkrai & Cresselia LEGEND 99/102 Top Foil");
  assert.equal(cardHeading(dialga), "Origin Forme Dialga-VSTAR 198/189");
  assert.equal(cardHeading(zoroark), "N's Zoroark ex 117 Super Rare");
});

test("Product.name do JSON-LD é o texto do h1", () => {
  const item = { ...klinklang, sku: "x", condition: "NM", qty: 1, price: 1, imageURL: "" };
  assert.equal(singleProductJsonLd(item).name, cardHeading(klinklang));
});

test("trilha, preço de mercado e aviso de esgotado usam o texto do h1; h1 com 32px no celular", () => {
  const pagina = ler("app/carta/[slug]/page.tsx");
  assert.match(pagina, /function cardLabel\(item: Single\): string \{\s*return cardHeading\(item\);\s*\}/);
  assert.match(pagina, /\{ name: cardLabel\(item\) \}/);
  assert.match(pagina, /<MarketPrice rows=\{market\} cardLabel=\{cardLabel\(item\)\} \/>/);
  const tela = ler("components/product/SingleDetailView.tsx");
  assert.match(tela, /<SoldOutBox\s+name=\{cardHeading\(item\)\}/);
  // Lote 190: o slab vai a 48px a partir de sm; a carta solta segue em 54px.
  assert.match(tela, /<h1\s+className=\{`[^`]*\btext-\[32px\][^`]*"sm:text-\[54px\]"[^`]*`\}\s*>\s*\{cardHeading\(item\)\}/);
  assert.doesNotMatch(tela, /<h1 className="[^"]*\btext-4xl\b/);
});
