import "./hooks.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// G1353 (gaps.md; Explorer 27/12): no llms-full, 56 das 128 coleções de carta avulsa saíam só
// com a sigla. Entra o nome só onde o site já tem fonte: o nome oficial em inglês (SET_NAMES),
// como antes, e o nome do deck de One Piece (DECK_NAMES), o mesmo do título da página. Sem fonte,
// a sigla fica como está. O filtro e a trilha da carta não mudam (setLabel).

const carta = (sku, game, gameLabel, set) => ({ sku, slug: sku, game, gameLabel, kind: "", number: "1", name: `Carta ${sku}`, set, qty: 1, imageURL: `https://exemplo.test/${sku}.jpg`, askBRL: 50, askUSD: 0, cardBRL: 55 });
const OP = (sku, set) => carta(sku, "onepiece", "One Piece Card Game", set);
const PK = (sku, set) => carta(sku, "pokemon", "Pokémon", set);
const ITENS = [OP("o1", "ST01"), OP("o2", "ST12"), OP("o3", "ST15"), OP("o4", "ST21"), OP("o5", "OP01"), OP("o6", "OP-PR"), OP("o7", "DON"), PK("p1", "M2A"), PK("p2", "MEW"), PK("p3", "SV2A"), PK("p4", "S8A-G"), PK("p5", "PAL")];
process.env.STOREFRONT_API = "https://api.exemplo.test";
globalThis.fetch = async () =>
  new Response(JSON.stringify({ fxRate: 5, count: ITENS.length, soldOut: [], kits: [], freeShippingMinBRL: 0, items: ITENS }), {
    headers: { "content-type": "application/json" },
  });

const { setLabel, setLlmsLabel, setTitleName } = await import("../lib/sets.ts");
const completo = await import("../app/llms-full.txt/route.ts");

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
  for (const [jogo, sigla] of [["pokemon", "M2A"], ["pokemon", "SV2A"], ["pokemon", "S8A-G"], ["onepiece", "OP-PR"], ["onepiece", "DON"]]) {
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
    "DON",
    "M2A",
    "MEW 151",
    "OP-PR",
    "OP01 Romance Dawn",
    "PAL Paldea Evolved",
    "S8A-G",
    "ST01 Straw Hat Crew",
    "ST12 Zoro and Sanji",
    "ST15 Red Edward.Newgate",
    "ST21 Gear5",
    "SV2A",
  ]);
  // O endereço continua o da sigla.
  assert.match(lista, /^- \[ST01 Straw Hat Crew\]\(https?:\/\/[^)]+\/singles\/onepiece\/colecao\/st01\): 1 carta, /m);
});

test("G1353.4 a rota do llms-full lê o setLlmsLabel", () => {
  const rota = le("app/llms-full.txt/route.ts");
  assert.match(rota, /`- \[\$\{setLlmsLabel\(g\.id, set\.code\)\}\]\(/);
  assert.ok(!rota.includes("${set.label}"));
});
