import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

const { searchCatalog } = await import("../lib/search.ts");

// Lote 268: buscas de gente real que davam zero com produto à venda. Reconferidas no ar
// na main c9f9f1d pelo Explorer em 20/12 (E303). Nomes, coleções e números copiados do
// catálogo do site em 20/12.
const single = (name, set, number, variant = "", extra = {}) => ({
  kind: "single", game: "pokemon", gameLabel: "Pokémon", name, set, number, variant, condition: "NM", language: "", slug: `${name}-${set}-${number}-${variant}`.toLowerCase(), ...extra,
});
const sealed = (name) => ({ kind: "sealed", game: "pokemon", gameLabel: "Pokémon", name, set: "SEALED", slug: name.toLowerCase() });
const accessory = (name) => ({ kind: "accessory", game: "acessorios", gameLabel: "Acessórios", name, set: "ACESSORIO", slug: name.toLowerCase() });

const CATALOG = {
  singles: [
    // Fora da ordem de propósito: o Psyduck da M2A vem antes no catálogo.
    single("Psyduck", "M2A", "199", "Art Rare JP"),
    single("Psyduck", "M2A", "199", "Art Rare JP cert 7904"),
    single("Charizard ex", "MEW", "199", "Special Illustration Rare"),
    single("Charizard VSTAR", "CZGG", "GG70"),
    single("Pikachu VMAX", "CZGG", "GG30"),
    single("Vaporeon-VMAX", "SWSHP", "SWSH182"),
  ],
  sealed: [
    sealed("Coleção Treinador Avançado - Celebração de 30 Anos"),
    sealed("Booster coleção de 30 Anos Japonês"),
    sealed("Box Coleção - Pokémon Center Hiroshima"),
  ],
  accessories: [
    accessory("GEM Shield Dual Matte - White"),
    accessory("GEM Shield Dual Matte - Black"),
    accessory("The One Sleeves - Matte: Preto"),
    accessory("Central Album - Color 3x3: Vermelho"),
    accessory("GEM Fichário Couro 3x3 - Preto"),
    accessory("GEM Commander Box - Branco / Cinza"),
    accessory("GEM Dice Box - Preto"),
  ],
  soldOut: {
    singles: [single("Alakazam", "MEW", "065", "Holo"), single("Charizard ex", "OBF", "125")],
    sealed: [],
    accessories: [],
  },
};

const find = (term) => searchCatalog(CATALOG, term);
const names = (list) => list.map((p) => p.name);

test("G253: o nome do jogo junto do acessório não zera a busca", () => {
  const sleeves = ["GEM Shield Dual Matte - White", "GEM Shield Dual Matte - Black", "The One Sleeves - Matte: Preto"];
  assert.deepEqual(names(find("sleeve pokemon").accessories).sort(), [...sleeves].sort());
  assert.deepEqual(names(find("shield pokemon").accessories).sort(), ["GEM Shield Dual Matte - Black", "GEM Shield Dual Matte - White"]);
  assert.equal(find("shield pokemon").order[0], "accessory");
  assert.deepEqual(names(find("album pokemon").accessories).sort(), ["Central Album - Color 3x3: Vermelho", "GEM Fichário Couro 3x3 - Preto"]);
  assert.deepEqual(names(find("porta deck pokemon").accessories), ["GEM Commander Box - Branco / Cinza"]);
  assert.equal(find("sleeve one piece").accessories.length, 3);
  // Só o nome do jogo continua sem acessório: "one piece" não traz The One Sleeves.
  assert.equal(find("pokemon").accessories.length, 0);
  assert.equal(find("one piece").accessories.length, 0);
  // Acessório que cita outro jogo não entra pelo nome do jogo.
  const other = { ...CATALOG, accessories: [accessory("Sleeves One Piece - Luffy")] };
  assert.equal(searchCatalog(other, "sleeve pokemon").accessories.length, 0);
});

test("G253: a cor vale nas duas línguas", () => {
  assert.deepEqual(names(find("sleeve branca").accessories), ["GEM Shield Dual Matte - White"]);
  assert.deepEqual(names(find("sleeve branco").accessories), ["GEM Shield Dual Matte - White"]);
  assert.deepEqual(names(find("sleeve preta").accessories).sort(), ["GEM Shield Dual Matte - Black", "The One Sleeves - Matte: Preto"]);
  assert.deepEqual(names(find("commander box white").accessories), ["GEM Commander Box - Branco / Cinza"]);
  assert.deepEqual(names(find("dice box black").accessories), ["GEM Dice Box - Preto"]);
});

test("G820: \"199 165\" e \"199-165\" são \"199/165\", e a carta da 151 vem primeiro", () => {
  for (const term of ["199/165", "199 165", "199-165", "199 - 165"]) {
    const r = find(term);
    assert.equal(r.byNumber?.number, "199/165", term);
    assert.deepEqual(r.byNumber.singles.map((c) => `${c.name} ${c.set}`), ["Charizard ex MEW", "Psyduck M2A", "Psyduck M2A"], term);
  }
  assert.deepEqual(find("gg30 gg70").byNumber?.singles.map((c) => c.name), ["Pikachu VMAX"]);
  // Sem carta com aquele número, o termo fica como veio: "op01 op02" são duas coleções.
  assert.equal(find("op01 op02").byNumber, undefined);
  assert.equal(find("200 165").byNumber, undefined);
  assert.equal(find("200/165").byNumber?.singles.length, 0);
  // Prefixo só de um lado é código de carta: fica como está.
  assert.equal(find("op16 118").byNumber, undefined);
  assert.equal(find("swsh182 2").byNumber, undefined);
});

test("G821: \"celebration\" acha a Celebração de 30 Anos, e o contrário", () => {
  const etb = ["Coleção Treinador Avançado - Celebração de 30 Anos"];
  assert.deepEqual(names(find("30th celebration elite trainer box").sealed), etb);
  assert.deepEqual(names(find("celebration etb").sealed), etb);
  const display = { ...CATALOG, sealed: [sealed("(CHN) Kit Colecionável - Card Display 30th Celebration - Sylveon")] };
  assert.equal(searchCatalog(display, "celebração").sealed.length, 1);
});

test("G823: \"card\" é como \"carta\": \"charizard card\" mostra os Charizard à venda", () => {
  const charizards = ["Charizard VSTAR", "Charizard ex"];
  for (const term of ["charizard card", "charizard cards", "charizard carta"]) {
    const r = find(term);
    assert.deepEqual(names(r.singles).sort(), charizards, term);
    assert.equal(r.soldOut.length, 0, term);
  }
});

test("G824: \"alakasam\" acha o Alakazam esgotado, e a tela diz a troca", async () => {
  const r = find("alakasam");
  assert.equal(r.total, 0);
  assert.equal(r.corrected, "alakazam");
  assert.deepEqual(names(r.soldOut), ["Alakazam"]);
  // A palavra à venda continua vindo primeiro, e quem pediu o termo exato não é trocado.
  assert.equal(find("charizrd").corrected, "charizard");
  assert.equal(find("charizrd").total, 2);
  assert.equal(searchCatalog(CATALOG, "alakasam", { exact: true }).soldOut.length, 0);
  // Termo sem parecido nenhum continua sem resultado.
  assert.equal(find("gato").soldOut.length, 0);

  const { readFileSync } = await import("node:fs");
  const page = readFileSync(new URL("../app/buscar/page.tsx", import.meta.url), "utf8");
  const soldOut = page.slice(page.indexOf("result.soldOut.length > 0 ?"));
  assert.match(soldOut, /<SearchTitle>“\{result\.corrected \?\? term\}”<\/SearchTitle>/);
  assert.match(soldOut, /\{result\.corrected && <CorrectedNote term=\{term\} corrected=\{result\.corrected\} \/>\}/);
  const note = readFileSync(new URL("../components/search/CorrectedNote.tsx", import.meta.url), "utf8");
  assert.match(note, /Mostrando resultado para “\{corrected\}”/);
  assert.match(note, /searchPath\(term, \{ exato: "1" \}\)/);
});
