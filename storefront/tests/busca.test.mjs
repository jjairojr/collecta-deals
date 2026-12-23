import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { searchCatalog } = await import("../lib/search.ts");
const { cleanTerm, searchPath } = await import("../lib/search-path.ts");

// Selados e acessórios do site em 11/12/2026, com as cartas que as buscas pedem.
const raw = JSON.parse(readFileSync(new URL("./busca-catalogo.json", import.meta.url), "utf8"));
const CATALOG = {
  singles: raw.singles.map((s) => ({ kind: "single", set: "", language: "", ...s })),
  sealed: raw.sealed.map((s) => ({ kind: "sealed", set: "", ...s })),
  accessories: raw.accessories.map((s) => ({ kind: "accessory", game: "acessorios", set: "", ...s })),
  soldOut: {
    singles: [{ kind: "single", slug: "snorlax", game: "pokemon", name: "Snorlax", set: "LORTG", number: "TG10", condition: "NM", language: "" }],
    sealed: [],
    accessories: [],
  },
};

const find = (term, options) => searchCatalog(CATALOG, term, options);
const counts = (r) => [r.sealed.length, r.singles.length, r.accessories.length];
const names = (list) => list.map((p) => p.name);

// termo: [selados, cartas, acessórios]
const COUNTS = {
  "gem pack": [4, 0, 0],
  etb: [6, 0, 0],
  "box treinador": [6, 0, 0],
  "coleção treinador avançado": [6, 0, 0],
  "elite trainer box": [6, 0, 0],
  "celebração de 30 anos": [9, 0, 0],
  "baralho batalha espeon ex": [1, 0, 0],
  "blisters triplos de reinado delta": [1, 0, 0],
  op18: [4, 0, 0],
  "op-18": [4, 0, 0],
  "op 18": [4, 0, 0],
  op17: [0, 11, 0],
  "op 17": [0, 11, 0],
  "dp-13": [1, 0, 0],
  pastas: [0, 0, 6],
  fichario: [0, 0, 6],
  graduada: [0, 14, 0],
  "psa 10": [0, 14, 0],
  // Lote 303 (G1008): "mew" fora de jeito de código não casa a coleção MEW. Era [0, 1, 0].
  "mew charizard": [0, 0, 0],
  "mew 199": [0, 1, 0],
  "op16 118": [0, 2, 0],
  "op16-118": [0, 2, 0],
  "mega rayquaza ex": [1, 0, 0],
  umbreon: [1, 0, 0],
  gengar: [0, 1, 0],
  pikachu: [0, 1, 0],
  "gem pack vol 2": [1, 0, 0],
  sleeve: [0, 0, 18],
  "deck box": [0, 0, 26],
  "commander box": [0, 0, 22],
  "dice box": [0, 0, 3],
  album: [0, 0, 6],
  toploader: [0, 0, 1],
};

for (const [term, expected] of Object.entries(COUNTS)) {
  test(`busca "${term}"`, () => assert.deepEqual(counts(find(term)), expected));
}

test("booster, sleeve, deck box e chinês acham selados e acessórios", () => {
  assert.match(names(find("booster").sealed)[0], /^Booster/);
  assert.match(names(find("sleeve").accessories)[0], /Sleeves/);
  assert.ok(names(find("sleeve").accessories).some((n) => /Shield/.test(n)));
  assert.deepEqual(names(find("deckbox").accessories), names(find("deck box").accessories));
  assert.equal(find("chinês").sealed.every((s) => s.name.startsWith("(CHN)")), true);
  assert.ok(find("chinês").sealed.length >= 8);
});

test("português é o idioma, e não o começo de outra palavra", () => {
  for (const termo of ["portugues", "português", "portuguesa", "pt"]) {
    const r = find(termo);
    assert.equal(r.sealed.length, 21, termo);
    assert.deepEqual(names([...r.singles, ...r.accessories]).filter((n) => /Portgas|Porta Playmat/.test(n)), [], termo);
  }
  assert.equal(names(find("portgas").singles).filter((n) => /Portgas/.test(n)).length, 5);
  assert.deepEqual(names(find("porta playmat").accessories), ["Central Tube - Prisma: Porta Playmat"]);
});

test("30 anos traz selados e cartas, com os selados na frente", () => {
  const r = find("30 anos");
  assert.deepEqual(r.order, ["sealed", "single"]);
  assert.equal(r.sealed.length, 13);
  assert.match(r.singles[0].name, /30 Anos/);
});

test("o nome vem antes da coleção: mew", () => {
  const r = find("mew");
  assert.deepEqual(names(r.singles.slice(0, 2)).sort(), ["Mew", "Mew-V"]);
  assert.equal(r.singles[2].set, "MEW");
});

test("palavras em qualquer ordem, com ponto, acento e maiúscula", () => {
  assert.deepEqual(names(find("luffy monkey").singles), names(find("Monkey.D.Luffy").singles));
  assert.deepEqual(counts(find("FICHÁRIO")), counts(find("fichario")));
  assert.deepEqual(names(find("zoroark n's").singles), names(find("ns zoroark").singles));
});

test("o nome que bate inteiro vem primeiro", () => {
  assert.match(find("elite trainer box").sealed[0].name, /^Elite Trainer Box/);
  assert.match(find("coleção treinador avançado").sealed[0].name, /^Coleção Treinador/);
});

test("erro de digitação acha e avisa; a busca exata não corrige", () => {
  const r = find("charizrd");
  assert.equal(r.corrected, "charizard");
  assert.deepEqual(names(r.singles), ["Charizard ex", "Charizard ex"]);
  assert.equal(find("charizrd", { exact: true }).total, 0);
  assert.equal(find("boster").corrected, "booster");
  assert.equal(find("lufy").corrected, "luffy");
  assert.equal(find("charizard").corrected, undefined);
});

test("nome parecido de outro personagem não é erro de digitação", () => {
  for (const term of ["latios", "nidorino", "mankey", "yugioh", "leafeon", "magic", "bleach"]) {
    assert.equal(find(term).total, 0, term);
  }
});

test("termo curto não traz lixo", () => {
  for (const term of ["a", "o", "de", "xyz", "bo"]) {
    assert.equal(find(term).total, 0, term);
  }
  assert.equal(find("mew").singles.some((s) => /Mewtwo/.test(s.name)), false);
});

test("o que a loja não tem cai na tela sem resultado, com um pedaço que acha", () => {
  assert.equal(find("ultra premium").total, 0);
  assert.equal(find("203/193").total, 0);
  const ivysaur = find("ivysaur 134/132");
  assert.deepEqual([ivysaur.total, ivysaur.parts], [0, ["ivysaur"]]);
  const lata = find("lata de mega força");
  assert.deepEqual([lata.total, lata.parts], [0, ["mega força", "lata"]]);
});

test("número com o total da coleção acha a carta certa junto do nome", () => {
  assert.deepEqual(names(find("ivysaur 167/165").singles), ["Ivysaur"]);
  assert.equal(find("167/165").total, 0);
  assert.equal(find("pikachu 167/165").total, 0);
  assert.equal(find("108/103").singles[0].number, "108/103");
});

test("\"alt art\" é a Alternate Art, do nome ou da variante (G391)", () => {
  // Lote 303 (G1007): na One Piece, "alt art" acha também a Parallel.
  const paralelas = find("parallel").singles.filter((s) => s.game === "onepiece" && s.variant === "Parallel");
  assert.deepEqual(names(find("alt art").singles).sort(), names([...find("alternate art").singles, ...paralelas]).sort());
  assert.ok(find("alt art").singles.length >= 6);
  assert.deepEqual(names(find("usopp alt art").singles), ["Usopp (Alternate Art)"]);
  assert.deepEqual(names(find("luffy alt art").singles), ["Monkey.D.Luffy (Alternate Art)"]);
  assert.deepEqual(names(find("vi alt art").singles), ["Vi - Peacekeeper (Alternate Art)"]);
  // Palavra curta fica como está: "alt" sozinho não vira outra coisa.
  assert.equal(find("alt").corrected, undefined);
});

test("selado importado acha pelo nome em inglês (G404)", () => {
  const sealed = (term) => names(find(term).sealed);
  for (const [en, pt] of [
    ["prismatic evolutions", "Evoluções Prismáticas"],
    ["phantasmal flames", "Fogo Fantasmagórico"],
    ["ascended heroes", "Heróis Excelsos"],
  ]) {
    const found = sealed(en);
    assert.ok(found.length > 0, en);
    assert.ok(found.every((n) => n.includes(pt)), `${en}: ${found}`);
    assert.deepEqual(found, sealed(pt), en);
  }
  assert.ok(sealed("phantasmal flames etb").length > 0);
  assert.ok(sealed("ascended heroes etb").length > 0);
});

test("código colado acha a carta como com hífen (G391)", () => {
  for (const [glued, spaced] of [["op17080", "op17-080"], ["OP16118", "OP16-118"], ["op12015", "op12-015"]]) {
    const a = find(glued);
    assert.ok(a.total > 0, glued);
    assert.deepEqual(names(a.singles), names(find(spaced).singles), glued);
  }
  // Fora do formato letras + 2 + 3 algarismos, nada muda.
  assert.equal(find("op1708").total, 0);
  assert.equal(find("op170800").total, 0);
});

test("só o número com o total: a regra fica, e vêm as cartas com aquele número (G390)", () => {
  const r = find("199/165");
  assert.equal(r.total, 0);
  assert.equal(r.byNumber.number, "199/165");
  assert.deepEqual(names(r.byNumber.singles).sort(), ["Charizard ex", "Psyduck"]);
  // O exemplo da tela (nome sem parênteses + o termo) acha a carta de verdade.
  for (const term of ["199/165", "203/193", "167/165", "gg30/gg70"]) {
    const { number, singles: cards } = find(term).byNumber;
    assert.ok(cards.length > 0, term);
    for (const card of cards) {
      const example = `${card.name.replace(/\s*\([^)]*\)/g, "").toLowerCase()} ${
        /^\d+\/\d+$/.test(number) ? number : card.number
      }`;
      assert.ok(find(example).singles.some((s) => s.slug === card.slug), example);
    }
  }
  // Com letras: o termo aparece como foi digitado, em maiúscula, e acha a carta "GG30".
  const gallery = find("gg30/gg70");
  assert.equal(gallery.byNumber.number, "GG30/GG70");
  assert.deepEqual(gallery.byNumber.singles.map((s) => s.number), ["GG30"]);
  // A tela usa os textos do Designer (lote-128.md, seção Designer).
  const tela = readFileSync(new URL("../components/search/NoResults.tsx", import.meta.url), "utf8");
  for (const texto of [
    "Cartas com o número {number}. Confira a coleção.",
    "Nenhuma carta em estoque com o número {number}. Busque com o nome da carta junto, ou pergunte no WhatsApp.",
    "Mais 1 carta com este número. ",
    "`Mais ${more} cartas com este número. Busque com o nome para achar a sua. `",
    "Para ir direto, busque com o nome:",
  ]) {
    assert.ok(tela.includes(texto), texto);
  }
  assert.deepEqual(names(find("charizard ex 199/165").singles), ["Charizard ex"]);
  // Carta gravada com outro total é de outra coleção: fica de fora.
  assert.equal(find("108/103").total, 1);
  assert.deepEqual(find("108/999").byNumber.singles, []);
  // Com nome, ou o número sem total, nada muda.
  assert.equal(find("ivysaur 134/132").byNumber, undefined);
  assert.equal(find("199").byNumber, undefined);
  assert.equal(find("199").total, 2);
  assert.equal(find("pikachu 167/165").byNumber, undefined);
});

test("número não casa com pedaço de outro número", () => {
  for (const s of find("16").singles) {
    assert.match(`${s.name} ${s.set} ${s.number}`, /(?<!\d)0*16(?!\d)/);
  }
  assert.equal(find("8118").total, 0);
});

test("carta esgotada aparece como esgotada, nunca no meio do estoque", () => {
  const r = find("snorlax");
  assert.deepEqual([r.total, names(r.soldOut)], [0, ["Snorlax"]]);
  assert.deepEqual(find("charizard").soldOut, []);
});

test("termo vazio, longo ou com símbolo não quebra", () => {
  for (const term of ["", "   ", "???", "%", "(((", "🔥", "\\", "ピカチュウ"]) {
    assert.equal(find(cleanTerm(term)).total, 0, term);
  }
  assert.equal(cleanTerm("a".repeat(500)).length, 80);
  assert.equal(cleanTerm(["luffy", "x"]), "luffy");
  assert.equal(cleanTerm(undefined), "");
});

test("endereço da busca guarda o termo inteiro", () => {
  const url = new URL(searchPath("203/193 & cia", { tipo: "cartas" }), "https://x");
  assert.equal(url.pathname, "/buscar");
  assert.equal(url.searchParams.get("q"), "203/193 & cia");
  assert.equal(url.searchParams.get("tipo"), "cartas");
});

test("G440: protetor acha sleeve, shield e toploader, e não as cartas Protector", () => {
  for (const termo of ["protetor", "protetores", "Protetor"]) {
    const r = find(termo);
    assert.equal(r.corrected, undefined, termo);
    assert.deepEqual(counts(r), [0, 0, find("sleeve").accessories.length + 1], termo);
    assert.ok(r.accessories.some((a) => /TopLoader/.test(a.name)), termo);
    assert.ok(r.accessories.some((a) => /Shield/.test(a.name)), termo);
  }
  // Quem escreve o nome da carta continua achando a carta.
  assert.deepEqual(names(find("protector").singles).sort(), ["Pakaa Protector", "Sacred Protector"]);
  assert.equal(find("protector").accessories.length, 0);
});

test("G441: capa, capinha, porta deck, pre release e tin acham o que a loja tem", () => {
  const sleeves = names(find("sleeve").accessories).sort();
  for (const termo of ["capa", "capinha", "capas"]) {
    assert.deepEqual(names(find(termo).accessories).sort(), sleeves, termo);
  }
  const decks = names(find("deck box").accessories).filter((n) => !/Dice Box/.test(n)).sort();
  for (const termo of ["porta deck", "portadeck"]) {
    assert.deepEqual(names(find(termo).accessories).sort(), decks, termo);
  }
  for (const termo of ["pre release", "prerelease", "pre-release", "pré lançamento"]) {
    assert.match(names(find(termo).sealed)[0], /Kit Pré-Lançamento/, termo);
  }
  for (const termo of ["tin", "tins"]) {
    assert.deepEqual(names(find(termo).sealed), names(find("lata").sealed), termo);
  }
  for (const termo of ["capa", "capinha", "porta deck", "portadeck", "pre release", "prerelease", "pre-release", "tin"]) {
    assert.equal(find(termo).corrected, undefined, termo);
    assert.ok(find(termo).total >= 1, termo);
  }
});

test("G465: protetor de carta acha o mesmo que protetor, sem as cartas Protector", () => {
  const protetor = names(find("protetor").accessories).sort();
  for (const termo of [
    "protetor de carta",
    "protetor para carta",
    "protetores de cartas",
    "Protetor pra carta",
    "protetor carta",
    "protetor de card",
  ]) {
    const r = find(termo);
    assert.equal(r.corrected, undefined, termo);
    assert.equal(r.singles.length, 0, termo);
    assert.equal(r.sealed.length, 0, termo);
    assert.deepEqual(names(r.accessories).sort(), protetor, termo);
  }
  // "carta" sozinha, ou ao lado de outra palavra, segue como antes.
  assert.ok(find("carta").singles.length > 0);
  assert.equal(find("carta").accessories.length, 0);
  assert.deepEqual(names(find("protector").singles).sort(), ["Pakaa Protector", "Sacred Protector"]);
});
