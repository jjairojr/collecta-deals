import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

// Lote 296 (G997, G998). Explorer 23/12, busca interna no ar (E409, E410): as buscas em
// português e "SV 151" davam "Não achamos" com a carta em estoque. As cartas são as do ar
// em 23/12, com nome, número, coleção e variante como o site mostra.
const { searchCatalog } = await import("../lib/search.ts");
const { cardTitle } = await import("../lib/titles.ts");
const { setLabel, setName } = await import("../lib/sets.ts");

const avulsa = (slug, game, set, name, number, variant = "", grade) => ({
  kind: "single",
  slug,
  game,
  gameLabel: game === "pokemon" ? "Pokémon" : "One Piece",
  set,
  name,
  number,
  variant,
  condition: "NM",
  language: "",
  price: 10,
  ...(grade ? { grade } : {}),
});

const CHARIZARD = "pokemon-charizard-ex-199-special-illustration-rare-psa-10";
const ERIKA = "pokemon-erika-s-invitation-203-special-illustration-rare-psa-10";
const SHANKS = "onepiece-shanks-004-alternate-art-st16-004-aa-alternate-art-nm";
const LIDER = "onepiece-monkey-d-luffy-st21-001-luffy-deck-st21-001-nm";
const LUFFY_014 = "onepiece-monkey-d-luffy-014-st21-014-foil-nm";
const CHOPPER = "onepiece-tony-tony-chopper-parallel-st21-008-pa-parallel-nm";
const LUFFY_119 = "onepiece-monkey-d-luffy-119-op05-119-nm";
const NATU = "pokemon-natu-151-091-151-foil-nm";
const PIKACHU = "pokemon-pikachu-gg30-en-nm";

const singles = [
  avulsa(CHARIZARD, "pokemon", "MEW", "Charizard ex", "199", "Special Illustration Rare", "PSA 10"),
  avulsa(ERIKA, "pokemon", "MEW", "Erika's Invitation", "203", "Special Illustration Rare", "PSA 10"),
  avulsa(SHANKS, "onepiece", "PRB2", "Shanks (004) (Alternate Art)", "ST16-004-AA", "Alternate Art"),
  avulsa(LIDER, "onepiece", "ST21", "Monkey.D.Luffy - ST21-001 (Luffy Deck)", "ST21-001"),
  avulsa(LUFFY_014, "onepiece", "ST21", "Monkey.D.Luffy", "ST21-014", "Foil"),
  avulsa(CHOPPER, "onepiece", "ST21", "Tony Tony.Chopper (Parallel)", "ST21-008-PA", "Parallel"),
  avulsa(LUFFY_119, "onepiece", "OP05", "Monkey.D.Luffy", "OP05-119"),
  // Natu é da PAF e tem o número 151: não é da coleção 151.
  avulsa(NATU, "pokemon", "PAF", "Natu (#151/091)", "151", "Foil"),
  avulsa(PIKACHU, "pokemon", "CZGG", "Pikachu", "GG30"),
];
const sealed = [
  { kind: "sealed", slug: "pokemon-chn-booster-collect-151-gathering", game: "pokemon", gameLabel: "Pokémon", set: "", name: "Booster Collect 151 Gathering (CHN)", price: 10 },
];
const catalog = { singles, sealed, accessories: [], soldOut: { singles: [], sealed: [], accessories: [] } };
const achou = (term) => searchCatalog(catalog, term).singles.map((s) => s.slug).sort();

test("G997: ilustração e arte alternativa acham como em inglês", () => {
  // Hoje: 0 nas três em português. Em inglês já achava.
  assert.deepEqual(achou("charizard ilustração"), [CHARIZARD]);
  assert.deepEqual(achou("charizard illustration"), [CHARIZARD]);
  assert.deepEqual(achou("charizard ilustração especial"), [CHARIZARD]);
  assert.deepEqual(achou("ilustração rara"), [CHARIZARD, ERIKA]);
  assert.deepEqual(achou("ilustracoes"), [CHARIZARD, ERIKA]);
  assert.deepEqual(achou("shanks arte alternativa"), [SHANKS]);
  // Lote 303 (G1007): na One Piece, a Parallel também é arte alternativa.
  assert.deepEqual(achou("arte alternativa"), [SHANKS, CHOPPER]);
  // O que já achava segue achando.
  assert.deepEqual(achou("shanks alt"), [SHANKS]);
  assert.deepEqual(achou("alternate art"), [SHANKS]);
});

test("G997: gear 5 acha o líder Gear 5, e lufy corrige também na frase", () => {
  // Hoje: 0. O nome do deck segue fora da busca: o Chopper e a outra Luffy da ST21 ficam fora.
  assert.deepEqual(achou("gear 5"), [LIDER]);
  assert.deepEqual(achou("gear5"), [LIDER]);
  assert.deepEqual(achou("luffy gear 5"), [LIDER]);
  const r = searchCatalog(catalog, "lufy gear 5");
  assert.deepEqual(r.singles.map((s) => s.slug), [LIDER]);
  assert.equal(r.corrected, "luffy gear 5");
  // "lufy" sozinho segue corrigindo para as 3 Luffy.
  assert.deepEqual(achou("lufy"), [LIDER, LUFFY_119, LUFFY_014].sort());
  assert.deepEqual(achou("chopper gear 5"), []);
});

test("G998: SV 151, escarlate e violeta 151 e scarlet violet 151 acham a coleção 151", () => {
  // Hoje: "Não achamos" nas três.
  for (const termo of ["SV 151", "sv151", "escarlate e violeta 151", "Escarlate e Violeta — 151", "scarlet violet 151", "Scarlet & Violet—151", "charizard sv 151"]) {
    const esperado = termo.startsWith("charizard") ? [CHARIZARD] : [CHARIZARD, ERIKA];
    assert.deepEqual(achou(termo), esperado, termo);
  }
  // Só cartas da MEW: o Natu 151 da PAF não entra, nem o selado chinês.
  assert.deepEqual(searchCatalog(catalog, "sv 151").sealed, []);
  // "151" sozinho segue como hoje: a coleção, o número 151 e o selado.
  assert.deepEqual(achou("151"), [CHARIZARD, ERIKA, NATU].sort());
  assert.equal(searchCatalog(catalog, "151").sealed.length, 1);
  // A sigla é do jogo: uma carta de outro jogo com a mesma sigla (exemplo inventado) fica fora.
  const outro = avulsa("riftbound-exemplo-mew-001", "riftbound", "MEW", "Exemplo", "001");
  const comOutro = { ...catalog, singles: [...singles, outro] };
  assert.deepEqual(searchCatalog(comOutro, "sv 151").singles.map((s) => s.slug).sort(), [CHARIZARD, ERIKA]);
});

test("G998: sv 151 acha a 151 com e sem código SV em estoque (o parse junta em 1 código)", () => {
  // Hipótese do Designer (design.md, Telas de busca): com um código "SV" no estoque, "sv 151"
  // vira uma palavra só. Confirmado: sem a 151, as partes vêm vazias com o SV e "151" sem ele.
  // A carta SV49 é um exemplo: não conferi se está em estoque.
  const sv = avulsa("pokemon-charizard-gx-sv49-exemplo", "pokemon", "HIF", "Charizard GX", "SV49");
  const com = (lista) => ({ ...catalog, singles: lista, sealed });
  assert.deepEqual(searchCatalog(com([...singles, sv]), "sv 151").singles.map((s) => s.slug).sort(), [CHARIZARD, ERIKA]);
  assert.deepEqual(searchCatalog(com([sv]), "sv 151").parts, []);
  assert.deepEqual(searchCatalog(com([]), "sv 151").parts, ["151"]);
});

test("sugestão de parte: sai da frase corrigida e sem número curto sozinho", () => {
  // Designer 23/12 (regra 1 do lote 296). No ar, sem a Gear 5 em estoque, "lufy gear 5"
  // sugeria "5". A coleção "Exemplo 5" é inventada, só para ter um "5" no nome de um produto.
  const semLider = singles.filter((s) => s.slug !== LIDER);
  const exemplo = { kind: "sealed", slug: "exemplo-colecao-5", game: "onepiece", gameLabel: "One Piece", set: "", name: "Exemplo Colecao 5", price: 10 };
  const cat = { ...catalog, singles: semLider, sealed: [...sealed, exemplo] };
  const r = searchCatalog(cat, "lufy gear 5");
  assert.equal(r.total, 0);
  assert.deepEqual(r.parts, ["luffy"]);
  assert.equal(r.corrected, undefined, "sem texto novo: a tela não diz que corrigiu");
  // Sem correção, o mesmo: o "5" sozinho não vira sugestão.
  assert.deepEqual(searchCatalog(cat, "luffy gear 5").parts, ["luffy"]);
  // O "151" fica: 3 algarismos e nome de coleção.
  assert.ok(searchCatalog(cat, "etb 151").parts.includes("151"));
  // Só números segue como hoje.
  assert.ok(searchCatalog(cat, "5").total > 0);
});

test("os casos que dão 0 porque não há produto seguem em 0", () => {
  for (const termo of ["charizard alt", "pikachu ilustração", "pikachu illustration rare", "etb 151"]) {
    assert.equal(searchCatalog(catalog, termo).total, 0, termo);
  }
});

test("o apelido fica só na busca: título, rótulo e nome da coleção não mudam", () => {
  assert.equal(setName("pokemon", "MEW"), "151");
  assert.equal(setLabel("pokemon", "MEW"), "MEW 151");
  assert.doesNotMatch(cardTitle(singles[0]), /Escarlate|Scarlet|SV/);
});

test("sugestão de parte: o \"30\" é exceção, como o \"151\" (SET_NUMBERS)", () => {
  // Designer 23/12 (#482): "30" é nome de coleção à venda (Celebração de 30 Anos); o "5" de
  // "gear 5" não é. Os selados "Exemplo ... 30 Anos" e "Exemplo ... 25" são inventados, só para
  // ter o número no nome de um produto em estoque.
  const trinta = { kind: "sealed", slug: "exemplo-booster-30-anos", game: "pokemon", gameLabel: "Pokémon", set: "", name: "Exemplo Booster Celebracao 30 Anos", price: 10 };
  const vinteCinco = { kind: "sealed", slug: "exemplo-colecao-25", game: "pokemon", gameLabel: "Pokémon", set: "", name: "Exemplo Colecao 25", price: 10 };
  const cinco = { kind: "sealed", slug: "exemplo-colecao-5", game: "onepiece", gameLabel: "One Piece", set: "", name: "Exemplo Colecao 5", price: 10 };
  const semLider = singles.filter((s) => s.slug !== LIDER);
  const cat = { ...catalog, singles: semLider, sealed: [...sealed, trinta, vinteCinco, cinco] };
  const partes = (termo) => searchCatalog(cat, termo).parts;
  assert.equal(searchCatalog(cat, "expansão 30").total, 0);
  assert.deepEqual(partes("expansão 30"), ["30"]);
  // Os outros números curtos seguem sem virar sugestão, mesmo com produto em estoque.
  assert.equal(searchCatalog(cat, "expansão 25").total, 0);
  assert.deepEqual(partes("expansão 25"), []);
  assert.deepEqual(partes("lufy gear 5"), ["luffy"]);
  assert.deepEqual(partes("gear 5"), []);
  // Só o "30" exato: "030" não é o "30".
  assert.ok(!partes("expansão 030").includes("30"));
  // "até 30" segue sendo preço.
  assert.ok(!partes("expansão até 30").includes("30"));
});

test("B9 (QA): o código da coleção com hífen ou minúscula acha o apelido", () => {
  // O catálogo de teste já vem com "ST21" e "MEW". Esta carta de teste vem com "ST-21" e "mew",
  // para o código passar pelo hífen e pela maiúscula antes de casar o apelido.
  const lider = avulsa("exemplo-luffy-st-21-001", "onepiece", "ST-21", "Monkey.D.Luffy - ST21-001 (Luffy Deck)", "ST21-001");
  const mew = avulsa("exemplo-charizard-mew-minuscula", "pokemon", "mew", "Charizard ex", "199", "Special Illustration Rare");
  const cat = { ...catalog, singles: [lider, mew], sealed: [] };
  assert.deepEqual(searchCatalog(cat, "gear 5").singles.map((s) => s.slug), ["exemplo-luffy-st-21-001"]);
  assert.deepEqual(searchCatalog(cat, "sv 151").singles.map((s) => s.slug), ["exemplo-charizard-mew-minuscula"]);
});
