import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1221: título de selado no Google. Regra do Designer aprovada pelo Lead
// (design.md, seção "G1221"): " | Collecta" sempre; acima de 60, cortar nesta ordem:
// jogo, subtítulo, série, abreviação de repetição, traços. Nome, código, coleção,
// pacotes e idioma nunca saem.
const catalogo = JSON.parse(readFileSync(new URL("./catalogo-168a.json", import.meta.url), "utf8"));
process.env.STOREFRONT_API = "https://teste.invalid";
process.env.STOREFRONT_TOKEN = "teste";
globalThis.fetch = async (url) =>
  new URL(String(url)).pathname === "/api/storefront"
    ? new Response(JSON.stringify(catalogo), { headers: { "content-type": "application/json" } })
    : new Response("", { status: 404 });

const { sealedPacks, sealedProductTitle, TITLE_MAX } = await import("../lib/titles.ts");
const { loadCatalog } = await import("../lib/catalog.ts");
const { renamedSealedTitle } = await import("../lib/sealed-names.ts");
const lido = await loadCatalog();
const titulo = (s) => sealedProductTitle(s).absolute;
const BRAND = " | Collecta";

const pokemon = (name, language = "Português", headline = name) => ({ game: "pokemon", gameLabel: "Pokémon", name, headline, language });
const onepiece = (name, language = "Inglês") => ({ game: "onepiece", gameLabel: "One Piece", name, headline: name, language });

// Os 5 exemplos do Designer, com o nome e a manchete do cadastro da loja.
const EXEMPLOS = [
  [onepiece("Booster Box One Piece OP18 The Dominance of God"), "Booster Box One Piece OP18 (24 pacotes) | Collecta"],
  [
    pokemon("Caixa de Booster - Megaevolução 6 - Reinado Delta", "Português", "Booster Box Megaevolução 6 - Reinado Delta"),
    "Booster Box Reinado Delta (36 pacotes) | Collecta",
  ],
  [pokemon("Box Coleção Mega Forças - Mega Darkrai"), "Box Mega Forças - Mega Darkrai (8 pacotes) | Collecta"],
  [
    pokemon("Baralho Pré Construído - Baralho Batalha de Liga - Mega Greninja ex"),
    "Baralho Batalha de Liga - Mega Greninja ex | Collecta",
  ],
];

test("G1221: os exemplos do Designer saem exatos, com a marca e até 60", () => {
  for (const [item, esperado] of EXEMPLOS) {
    assert.equal(titulo(item), esperado, item.name);
    assert.ok(esperado.length <= TITLE_MAX, esperado);
  }
});

test("G1221 e G1321: a ETB PC de Fogo Fantasmagórico guarda os 11 pacotes, mesmo acima de 60", () => {
  // G1321: a lista oficial dá 11 pacotes, e pacotes não saem do title. Com o nome do cadastro,
  // fica com 62. No ar vale o title fixo da G1317 (lib/sealed-names.ts), que não muda.
  const etb = pokemon("Coleção Treinador Avançado - Megaevolução 2 - Fogo Fantasmagórico - Pokémon Center", "Inglês");
  assert.equal(titulo(etb), "ETB Fogo Fantasmagórico Pokémon Center (11 pacotes) | Collecta");
});

test("G1221: a Booster Box OP18 guarda o '(24 pacotes)' e o código", () => {
  const box = EXEMPLOS[0][0];
  assert.equal(sealedPacks(box), "(24 pacotes)");
  const t = titulo(box);
  assert.ok(t.includes("(24 pacotes)"), t);
  assert.ok(t.includes("OP18"), t);
  assert.ok(t.endsWith(BRAND), t);
});

test("G1221: todo selado à venda tem a marca; até 60 quando a regra permite", () => {
  assert.ok(lido.sealed.length > 10, "o recorte tem selados à venda");
  for (const s of lido.sealed) {
    const t = titulo(s);
    assert.ok(t.endsWith(BRAND), `${s.slug}: ${t}`);
    assert.equal(t.split(BRAND).length, 2, `${s.slug}: a marca entra uma vez`);
    const packs = sealedPacks(s);
    // G1317: o title fixo do produto renomeado já foi ao CEO e não muda aqui.
    if (packs && !renamedSealedTitle(s.slug, s.name)) {
      assert.ok(t.includes(packs), `${s.slug}: os pacotes ficam (${t})`);
    }
    if (t.length > TITLE_MAX) {
      // Passou de 60: só depois de todos os cortes. O jogo saiu e não sobrou traço.
      assert.ok(!t.includes(` · ${s.gameLabel}`), `${s.slug}: o jogo sai antes de passar de 60 (${t})`);
      assert.ok(!/\s[-–]\s/.test(t), `${s.slug}: os traços saem antes de passar de 60 (${t})`);
    }
  }
});

test("G1221: nome, código, pacotes e idioma não saem, mesmo acima de 60", () => {
  const longo = onepiece("Playmat Oficial Edição Limitada Vol. 9 OP18 The Dominance of God - Cinco Sábios + Trono Vazio");
  const t = titulo(longo);
  assert.ok(t.length > TITLE_MAX);
  assert.equal(t, "Playmat Oficial Edição Limitada Vol. 9 OP18 Cinco Sábios + Trono Vazio | Collecta");
  // Idioma no nome ("(CHN)") fica, mesmo passando de 60.
  const chn = pokemon("(CHN) Kit Colecionável - Card Display 30th Celebration - Greninja", "Chinês");
  const tc = titulo(chn);
  assert.ok(tc.startsWith("(CHN) "), tc);
  assert.ok(tc.endsWith(BRAND), tc);
  // O ETB guarda os pacotes e a marca; "– Elite Trainer Box" (G1247) cabe aqui, em 60.
  const etb = pokemon("Coleção Treinador Avançado (ING) - Escarlate e Violeta 10.5 - Reinado Delta", "Inglês");
  assert.equal(titulo(etb), "ETB Reinado Delta (9 pacotes) – Elite Trainer Box | Collecta");
});
