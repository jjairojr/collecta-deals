import "./hooks.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// G1353 (gaps.md; Explorer 27/12): no llms-full, 56 das 128 coleções de carta avulsa saíam só
// com a sigla. Entra o nome só onde o site já tem fonte: o nome oficial em inglês (SET_NAMES),
// como antes, e o nome do deck de One Piece (DECK_NAMES), o mesmo do título da página. Sem fonte,
// a sigla fica como está. O filtro e a trilha da carta não mudam (setLabel).
// G1353 (Explorer, explorer.md "G1353 nomes das coleções", 27/12): mais 46 nomes oficiais, só no
// llms (LLMS_SET_NAMES). 5 siglas sem fonte ficam só com a sigla. DON não é coleção e sai da lista.

const carta = (sku, game, gameLabel, set) => ({ sku, slug: sku, game, gameLabel, kind: "", number: "1", name: `Carta ${sku}`, set, qty: 1, imageURL: `https://exemplo.test/${sku}.jpg`, askBRL: 50, askUSD: 0, cardBRL: 55 });
const OP = (sku, set) => carta(sku, "onepiece", "One Piece Card Game", set);
const PK = (sku, set) => carta(sku, "pokemon", "Pokémon", set);
const RB = (sku, set) => carta(sku, "riftbound", "Riftbound", set);
const ITENS = [OP("o1", "ST01"), OP("o2", "ST12"), OP("o3", "ST15"), OP("o4", "ST21"), OP("o5", "OP01"), OP("o6", "OP-PR"), OP("o7", "DON"), PK("p1", "M2A"), PK("p2", "MEW"), PK("p3", "SV2A"), PK("p4", "S8A-G"), PK("p5", "PAL"), PK("p6", "SV0D"), PK("p7", "CLF"), RB("r1", "RAD"), RB("r2", "ROPP")];
process.env.STOREFRONT_API = "https://api.exemplo.test";
globalThis.fetch = async () =>
  new Response(JSON.stringify({ fxRate: 5, count: ITENS.length, soldOut: [], kits: [], freeShippingMinBRL: 0, items: ITENS }), {
    headers: { "content-type": "application/json" },
  });

const { llmsListsSet, setLabel, setLlmsLabel, setName, setTitleName } = await import("../lib/sets.ts");
const completo = await import("../app/llms-full.txt/route.ts");

// A tabela do Explorer (explorer.md, "G1353 nomes das coleções"): sigla, jogo e nome oficial.
const NOMES = [
  ["M2A", "ハイクラスパック「MEGAドリームex」"],
  ["S12A", "ハイクラスパック「VSTARユニバース」"],
  ["M-P", "ポケモンカードゲーム MEGA プロモカード"],
  ["SV7", "拡張パック「ステラミラクル」"],
  ["SV9", "拡張パック「バトルパートナーズ」"],
  ["M2", "拡張パック「インフェルノX」"],
  ["M5", "MEGA 拡張パック「アビスアイ」"],
  ["SV1V", "拡張パック「バイオレットex」"],
  ["SV3", "拡張パック「黒炎の支配者」"],
  ["SV5A", "強化拡張パック「クリムゾンヘイズ」"],
  ["SV6", "拡張パック「変幻の仮面」"],
  ["M1S", "拡張パック「メガシンフォニア」"],
  ["M4", "MEGA 拡張パック「ニンジャスピナー」"],
  ["SV4K", "拡張パック「古代の咆哮」"],
  ["SV7A", "強化拡張パック「楽園ドラゴーナ」"],
  ["SV1S", "拡張パック「スカーレットex」"],
  ["SV2D", "拡張パック「クレイバースト」"],
  ["M1L", "拡張パック「メガブレイブ」"],
  ["M3", "拡張パック「ムニキスゼロ」"],
  ["SV1A", "強化拡張パック「トリプレットビート」"],
  ["SV5M", "拡張パック「サイバージャッジ」"],
  ["SV8", "拡張パック「超電ブレイカー」"],
  ["SV2A", "強化拡張パック「ポケモンカード151」"],
  ["SV4M", "拡張パック「未来の一閃」"],
  ["SV5K", "拡張パック「ワイルドフォース」"],
  ["SV9A", "強化拡張パック「熱風のアリーナ」"],
  ["S8A", "拡張パック「25th ANNIVERSARY COLLECTION」"],
  ["SV2P", "拡張パック「スノーハザード」"],
  ["MBG", "スターターセットMEGA メガゲンガーex"],
  ["S10B", "強化拡張パック「Pokémon GO」"],
  ["S11A", "強化拡張パック「白熱のアルカナ」"],
  ["S8A-G", "25th ANNIVERSARY GOLDEN BOX"],
  ["SV10", "拡張パック「ロケット団の栄光」"],
  ["SV11B", "拡張パック「ブラックボルト」"],
  ["SV3A", "強化拡張パック「レイジングサーフ」"],
  ["SV6A", "強化拡張パック「ナイトワンダラー」"],
  ["CLF", "ポケモンカードゲーム Classic"],
  ["CLK", "ポケモンカードゲーム Classic"],
  ["CLL", "ポケモンカードゲーム Classic"],
  ["S8A-P", "プロモカードパック「25th ANNIVERSARY edition」"],
  ["S8B", "ハイクラスパック「VMAXクライマックス」"],
  ["SM11B", "強化拡張パック「ドリームリーグ」"],
  ["SV8A", "ハイクラスパック「テラスタルフェスex」"],
  ["SVG", "スペシャルデッキセットex フシギバナ・リザードン・カメックス"],
].map(([sigla, nome]) => ["pokemon", sigla, nome]).concat([
  ["onepiece", "OP-PR", "Promotion card"],
  ["riftbound", "RAD", "Radiance"],
]);
const INCERTAS = [["pokemon", "S-P"], ["pokemon", "SWSHP"], ["pokemon", "SV0D"], ["pokemon", "SWSD"], ["riftbound", "ROPP"]];

const le = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const rotulos = (txt) => [...txt.matchAll(/^- \[([^\]]+)\]\(https?:\/\/[^)]+\/singles\/[a-z]+\/colecao\//gm)].map((m) => m[1]);

test("G1353.1 setLlmsLabel: nome em inglês, senão o do deck, senão só a sigla", () => {
  assert.equal(setLlmsLabel("onepiece", "OP01"), "OP01 Romance Dawn");
  assert.equal(setLlmsLabel("pokemon", "MEW"), "MEW 151");
  // Como antes, o llms segue com o nome em inglês, não o português ("Evoluções em Paldea").
  assert.equal(setLlmsLabel("pokemon", "PAL"), "PAL Paldea Evolved");
  assert.equal(setLlmsLabel("onepiece", "ST01"), "ST01 Straw Hat Crew");
  assert.equal(setLlmsLabel("onepiece", "ST12"), "ST12 Zoro and Sanji");
  assert.equal(setLlmsLabel("onepiece", "ST15"), "ST15 Red Edward.Newgate");
  assert.equal(setLlmsLabel("onepiece", "ST21"), "ST21 Gear5");
  // O deck é de One Piece: em outro jogo a mesma sigla não ganha nome.
  assert.equal(setLlmsLabel("pokemon", "ST01"), "ST01");
  // Sem fonte oficial, só a sigla (G1353, Explorer 27/12).
  for (const [jogo, sigla] of INCERTAS) {
    assert.equal(setLlmsLabel(jogo, sigla), sigla, sigla);
  }
  // O nome do llms é o mesmo do título da página.
  for (const sigla of ["ST01", "ST12", "ST15", "ST21"]) {
    assert.equal(setLlmsLabel("onepiece", sigla), `${sigla} ${setTitleName("onepiece", sigla).name}`);
  }
});

test("G1353.2 o filtro e a trilha da carta seguem com o setLabel de antes", () => {
  assert.equal(setLabel("onepiece", "ST01"), "ST01");
  assert.equal(setLabel("onepiece", "OP01"), "OP01 Romance Dawn");
  assert.equal(setLabel("pokemon", "M2A"), "M2A");
});

test("G1353.3 llms-full: a lista de coleções usa o nome onde há fonte", async () => {
  const txt = await (await completo.GET()).text();
  const lista = txt.slice(txt.indexOf("## Cartas avulsas por coleção"));
  assert.deepEqual(rotulos(lista).sort(), [
    "CLF ポケモンカードゲーム Classic",
    "M2A ハイクラスパック「MEGAドリームex」",
    "MEW 151",
    "OP-PR Promotion card",
    "OP01 Romance Dawn",
    "PAL Paldea Evolved",
    "RAD Radiance",
    "ROPP",
    "S8A-G 25th ANNIVERSARY GOLDEN BOX",
    "ST01 Straw Hat Crew",
    "ST12 Zoro and Sanji",
    "ST15 Red Edward.Newgate",
    "ST21 Gear5",
    "SV0D",
    "SV2A 強化拡張パック「ポケモンカード151」",
  ]);
  // DON não é coleção: nem linha, nem endereço da coleção DON.
  assert.ok(!/\/singles\/onepiece\/colecao\/don\)/.test(lista));
  assert.ok(!rotulos(lista).some((r) => /^DON\b/.test(r)));
  // O endereço continua o da sigla.
  assert.match(lista, /^- \[ST01 Straw Hat Crew\]\(https?:\/\/[^)]+\/singles\/onepiece\/colecao\/st01\): 1 carta, /m);
});

test("G1353.4 a rota do llms-full lê o setLlmsLabel", () => {
  const rota = le("app/llms-full.txt/route.ts");
  assert.match(rota, /`- \[\$\{setLlmsLabel\(g\.id, set\.code\)\}\]\(/);
  assert.ok(!rota.includes("${set.label}"));
});

test("G1353.5 as 46 siglas com fonte saem com o nome oficial; as 5 incertas, só com a sigla", () => {
  assert.equal(NOMES.length, 46);
  for (const [jogo, sigla, nome] of NOMES) {
    assert.equal(setLlmsLabel(jogo, sigla), `${sigla} ${nome}`, sigla);
    // A sigla do cadastro em minúsculas acha o mesmo nome.
    assert.equal(setLlmsLabel(jogo, sigla.toLowerCase()), `${sigla.toLowerCase()} ${nome}`, sigla);
  }
  assert.equal(INCERTAS.length, 5);
  for (const [jogo, sigla] of INCERTAS) {
    assert.equal(setLlmsLabel(jogo, sigla), sigla, sigla);
  }
  // CLF, CLK e CLL levam só o nome do produto, sem dizer qual deck é qual.
  assert.equal(new Set(["CLF", "CLK", "CLL"].map((c) => setLlmsLabel("pokemon", c).slice(4))).size, 1);
  // O nome é do jogo dele: a mesma sigla em outro jogo fica sem nome.
  assert.equal(setLlmsLabel("onepiece", "M2A"), "M2A");
  assert.equal(setLlmsLabel("pokemon", "RAD"), "RAD");
});

test("G1353.6 DON não é coleção: fica fora da lista do llms-full", () => {
  assert.equal(llmsListsSet("onepiece", "DON"), false);
  assert.equal(llmsListsSet("onepiece", "don"), false);
  assert.equal(llmsListsSet("onepiece", "OP-PR"), true);
  assert.equal(llmsListsSet("pokemon", "DON"), true);
  assert.equal(setLlmsLabel("onepiece", "DON"), "DON");
});

test("G1353.7 os nomes novos ficam só no llms: busca, filtro, trilha e título não mudam", () => {
  for (const [jogo, sigla] of NOMES) {
    assert.equal(setName(jogo, sigla), undefined, sigla);
    assert.equal(setLabel(jogo, sigla), sigla, sigla);
    assert.equal(setTitleName(jogo, sigla).name, undefined, sigla);
  }
});
