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
  assert.deepEqual(achou("arte alternativa"), [SHANKS]);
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
