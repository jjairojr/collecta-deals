import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1338: nome escrito como se fala ("xarizard", "jengar") e apelido de raridade ("sir", "ir").
// G1339: "005" e "001" são número de carta, não o "5" de "Vol.5" ou de "EB05".
// O catálogo de busca.test.mjs (o site em 11/12), mais cartas inventadas no formato do real.
const { searchCatalog } = await import("../lib/search.ts");
const { sound, withAliases } = await import("../lib/search-terms.ts");

const raw = JSON.parse(readFileSync(new URL("./busca-catalogo.json", import.meta.url), "utf8"));
let n = 0;
const card = (game, name, number, set, extra = {}) => ({
  kind: "single",
  slug: `g1338-${++n}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
  game,
  name,
  set,
  number,
  condition: "NM",
  language: "",
  ...extra,
});

const pikaV = [
  card("pokemon", "Pikachu V", "005", "25th Anniversary Golden Box", { grade: "PSA 10", language: "JP" }),
  card("pokemon", "Pikachu V", "005", "25th Anniversary Golden Box", { grade: "PSA 10", language: "JP" }),
];
const op09 = card("onepiece", "Shanks", "OP09-005", "OP09");
const op10 = card("onepiece", "Trafalgar Law", "OP10-005", "OP10");
const st01 = card("onepiece", "Sanji", "ST01-005", "ST01");
const eb05 = card("onepiece", "Rebecca", "EB05-018", "EB05");
const op05 = card("onepiece", "Trafalgar Law", "OP05-069", "OP05");
const op01 = card("onepiece", "Roronoa Zoro", "OP01-001", "OP01");
const weAre = card("onepiece", "We Are!", "EB02-020", "EB02", { variant: "Foil EN" });
const op13 = card("onepiece", "Portgas.D.Ace", "OP13-028", "OP13");
const gg30 = card("pokemon", "Pikachu", "GG30/GG70", "Crown Zenith");
const mewtwo = card("pokemon", "Mewtwo V", "030", "S10B", { grade: "PSA 10", language: "JP" });
const sar = card("pokemon", "Pikachu ex", "234/187", "SV8a", { variant: "Special Art Rare", language: "JP" });
const secret = card("onepiece", "Gol.D.Roger", "OP13-118", "OP13", { variant: "Secret Rare" });
const gold = card("pokemon", "Mew ex", "232/091", "Paldean Fates", { variant: "Gold" });
const lugia = card("pokemon", "Lugia V", "186/195", "Silver Tempest");

const EXTRA = [...pikaV, op09, op10, st01, eb05, op05, op01, weAre, op13, gg30, mewtwo, sar, secret, gold];
const catalogOf = (extra = EXTRA) => ({
  singles: [...raw.singles.map((s) => ({ kind: "single", set: "", language: "", ...s })), ...extra],
  sealed: raw.sealed.map((s) => ({ kind: "sealed", set: "", ...s })),
  accessories: raw.accessories.map((s) => ({ kind: "accessory", game: "acessorios", set: "", ...s })),
  soldOut: { singles: [lugia], sealed: [], accessories: [] },
});
const CATALOG = catalogOf();

const find = (term, options) => searchCatalog(CATALOG, term, options);
const all = (r) => [...r.sealed, ...r.singles, ...r.accessories];
const slugs = (r) => all(r).map((p) => p.slug).sort();
const named = (r, re) => r.total > 0 && all(r).every((p) => re.test(p.name));
const variantOrName = (p) => `${p.name} ${p.variant ?? ""}`;

/* ── G1338: os 14 termos ───────────────────────────────────────── */

test('G1338 "xarizard" acha Charizard pelo som', () => {
  const r = find("xarizard");
  assert.equal(r.corrected, "charizard");
  assert.ok(named(r, /Charizard/));
});

test('G1338 "pikaxu" acha Pikachu pelo som', () => {
  const r = find("pikaxu");
  assert.equal(r.corrected, "pikachu");
  assert.ok(named(r, /Pikachu/));
});

test('G1338 "chanks" acha Shanks pelo som', () => {
  const r = find("chanks");
  assert.equal(r.corrected, "shanks");
  assert.ok(named(r, /Shanks/));
});

test('G1338 "sir" é Special Illustration Rare', () => {
  const r = find("sir");
  assert.ok(r.singles.length >= 4);
  assert.ok(r.singles.every((p) => /special illustration rare/i.test(variantOrName(p))));
  assert.deepEqual(slugs(r), slugs(find("special illustration rare")));
});

test('G1338 "sar" é Special Art Rare', () => {
  const r = find("sar");
  assert.ok(r.singles.some((p) => p.slug === sar.slug));
  assert.deepEqual(slugs(r), slugs(find("special art rare")));
});

test('G1338 "dourada" é Gold', () => {
  const r = find("dourada");
  assert.ok(r.singles.some((p) => p.slug === gold.slug));
  assert.deepEqual(slugs(r), slugs(find("gold")));
  assert.deepEqual(slugs(find("carta dourada")), slugs(find("carta gold")));
});

test('G1338 "jengar" acha Gengar pelo som (g antes de e/i soa j)', () => {
  assert.equal(sound("gengar"), sound("jengar"));
  const r = find("jengar");
  assert.equal(r.corrected, "gengar");
  assert.ok(named(r, /Gengar/));
});

test('G1338 "lujia" acha o Lugia esgotado, com página', () => {
  assert.equal(sound("lugia"), sound("lujia"));
  const r = find("lujia");
  assert.equal(r.total, 0);
  assert.deepEqual(r.soldOut.map((p) => p.slug), [lugia.slug]);
});

test('G1338 "miutu" acha Mewtwo', () => {
  assert.ok(find("miutu").singles.some((p) => p.slug === mewtwo.slug));
  assert.ok(named(find("miutu"), /Mewtwo/));
});

test('G1338 "mew2" acha Mewtwo, e "mew" segue sem Mewtwo', () => {
  assert.equal(withAliases("mew2"), "mewtwo");
  assert.ok(named(find("mew2"), /Mewtwo/));
  assert.ok(named(find("mew 2"), /Mewtwo/));
  assert.equal(find("mew").singles.some((p) => /Mewtwo/.test(p.name)), false);
});

test('G1338 "zard" acha Charizard', () => {
  const r = find("zard");
  assert.ok(named(r, /Charizard/));
  const charizard = slugs(find("charizard"));
  assert.ok(slugs(r).every((s) => charizard.includes(s)));
  assert.ok(r.singles.length >= 2);
});

test('G1338 "ir" é igual a "illustration rare"', () => {
  const r = find("ir");
  assert.ok(r.singles.length >= 3);
  assert.deepEqual(slugs(r), slugs(find("illustration rare")));
  // "sir" não vira "s" + "illustration rare".
  assert.equal(withAliases("sir"), "special illustration rare");
});

test('G1338 "sr" é Super Rare', () => {
  const r = find("sr");
  assert.ok(r.singles.length >= 1);
  assert.ok(r.singles.every((p) => /super rare/i.test(variantOrName(p))));
  assert.deepEqual(slugs(r), slugs(find("super rare")));
});

test('G1338 "secreta" é Secret Rare', () => {
  const r = find("secreta");
  assert.ok(r.singles.some((p) => p.slug === secret.slug));
  assert.deepEqual(slugs(r), slugs(find("secret")));
});

test('G1338 "secreta" com as Secret só esgotadas mostra a página delas, como "secret"', () => {
  const lugiaSecret = card("pokemon", "Lugia VSTAR (Secret)", "211", "SWSH12");
  const gone = { ...CATALOG, soldOut: { ...CATALOG.soldOut, singles: [lugia, lugiaSecret] } };
  const semSecret = { ...gone, singles: gone.singles.filter((p) => p.slug !== secret.slug) };
  const r = searchCatalog(semSecret, "secreta");
  assert.equal(r.total, 0);
  assert.deepEqual(r.soldOut.map((p) => p.slug), [lugiaSecret.slug]);
  assert.deepEqual(r.soldOut, searchCatalog(semSecret, "secret").soldOut);
});

/* ── G1338: o que já funciona fica igual ───────────────────────── */

test('G1338 "picachu" segue corrigido para pikachu', () => {
  const r = find("picachu");
  assert.equal(r.corrected, "pikachu");
  assert.ok(named(r, /Pikachu/));
});

test('G1338 "gato" e "nidorino" seguem sem troca', () => {
  for (const term of ["gato", "nidorino"]) {
    const r = find(term);
    assert.equal(r.corrected, undefined, term);
    assert.equal(r.total, 0, term);
  }
});

test('G1338 código de carta segue igual: "eb02-020", "eb02 020", "op13 28"', () => {
  assert.deepEqual(slugs(find("eb02-020")), [weAre.slug]);
  assert.deepEqual(slugs(find("eb02 020")), [weAre.slug]);
  assert.deepEqual(slugs(find("op13 28")), [op13.slug]);
});

test('G1338 apelidos de sempre: "alt art", "aa", "etb", "slab", "pika"', () => {
  assert.deepEqual(slugs(find("alt art")), slugs(find("alternate art")));
  assert.ok(find("alt art").singles.length >= 6);
  assert.ok(find("aa").singles.length >= 1);
  assert.equal(find("etb").sealed.length, 6);
  assert.ok(find("slab").singles.length >= 1);
  assert.ok(find("slab").singles.every((p) => p.grade));
  assert.ok(named(find("pika"), /Pikachu|Pika/));
});

test("G1338 o apelido só entra quando o termo como foi digitado não acha nada", () => {
  // "illustration rare" acha como está: não vira outra coisa.
  assert.equal(find("illustration rare").corrected, undefined);
  assert.equal(withAliases("charizard"), undefined);
});

/* ── G1339: número com zero na frente ──────────────────────────── */

const cardNumber5 = [...pikaV, op09, op10, st01].map((c) => c.slug);

test('G1339 "005" traz só cartas de número 5, sem Playmat, ETB nem EB05', () => {
  const r = find("005");
  assert.equal(r.sealed.length, 0);
  assert.equal(r.accessories.length, 0);
  for (const slug of cardNumber5) {
    assert.ok(r.singles.some((p) => p.slug === slug), slug);
  }
  assert.ok(r.singles.every((p) => /(^|-)0*5(\b|-|\/)/.test(p.number)), r.singles.map((p) => p.number).join(", "));
  assert.equal(r.singles.some((p) => p.slug === eb05.slug || p.slug === op05.slug), false);
});

test('G1339 "001" traz a carta 001, sem o kit Vol.1', () => {
  const r = find("001");
  assert.equal(r.sealed.length, 0);
  assert.ok(r.singles.some((p) => p.slug === op01.slug));
  assert.ok(r.singles.every((p) => /(^|-)0*1(\b|-|\/)/.test(p.number)), r.singles.map((p) => p.number).join(", "));
});

test('G1339 "030" acha a GG30/GG70 e o Mewtwo 030; "070" não acha a GG30/GG70', () => {
  const r = find("030");
  assert.ok(r.singles.some((p) => p.slug === gg30.slug));
  assert.ok(r.singles.some((p) => p.slug === mewtwo.slug));
  assert.equal(find("070").singles.some((p) => p.slug === gg30.slug), false);
});

test('G1339 iguais a hoje: "pikachu 005" (2), "eb02-020" (1), "pikachu 025" (não temos)', () => {
  assert.deepEqual(slugs(find("pikachu 005")), pikaV.map((c) => c.slug).sort());
  assert.deepEqual(slugs(find("eb02-020")), [weAre.slug]);
  assert.deepEqual(slugs(find("op09-005")), [op09.slug]);
  const r = find("pikachu 025");
  assert.equal(r.total, 0);
  assert.equal(r.missingCardNumber, "025");
});

test('G1339 sem carta com o número, cai no "Não temos a carta 005"', () => {
  // Só selados, acessórios e cartas com "5" fora do número (EB05-018, OP05-069).
  const r = searchCatalog({ ...CATALOG, singles: [eb05, op05] }, "005");
  assert.equal(r.total, 0);
  assert.equal(r.missingCardNumber, "005");
});
