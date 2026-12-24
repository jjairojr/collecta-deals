import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1042: o title da carta avulsa é nome + código + versão, sem repetir a versão e sem preço.
// Catálogos de teste, com dado inventado.
process.env.STOREFRONT_API = "https://teste.invalid";
process.env.STOREFRONT_TOKEN = "teste";
const { cardTitle } = await import("../lib/titles.ts");
const { loadCatalog } = await import("../lib/catalog.ts");

const ler = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url), "utf8"));
const LABEL = { pokemon: "Pokémon", onepiece: "One Piece", riftbound: "Riftbound" };
const carta = (game, name, number, set, variant = "") => ({ game, gameLabel: LABEL[game], name, number, set, variant });

globalThis.fetch = async () => Response.json(ler("./catalogo-168a.json"));
const loja = (await loadCatalog()).singles;
const busca = ler("./busca-catalogo.json").singles.map((s) => ({ ...s, gameLabel: LABEL[s.game] }));
const todas = [...new Map([...loja, ...busca].map((s) => [s.slug, s])).values()];
const porSlug = (slug) => todas.find((s) => s.slug === slug) ?? assert.fail(slug);
const porNome = (name, number) => todas.find((s) => s.name === name && s.number === number) ?? assert.fail(name);
const vezes = (t, w) => t.split(w).length - 1;

test("G1042.1: a carta Alternate Art leva a versão no title, uma vez só", () => {
  const casos = [
    [porNome("Monkey.D.Luffy (Alternate Art)", "OP12-015-AA"), "Monkey.D.Luffy OP12-015-AA Alternate Art – One Piece"],
    [porNome("Usopp (Alternate Art)", "OP17-080-AA"), "Usopp OP17-080-AA Alternate Art – One Piece"],
    [porNome("Rebecca (Alternate Art)", "EB05-018"), "Rebecca EB05-018 Alternate Art – One Piece"],
    [porNome("Kyo (Pandaman)", "OP17-045-PA"), "Kyo OP17-045-PA Pandaman Parallel – One Piece"],
    [carta("onepiece", "Monkey.D.Luffy Alternate Art", "OP12-015-AA", "OP12", "Alternate Art"), "Monkey.D.Luffy Alternate Art OP12-015-AA – One Piece"],
    // O nome já diz a versão: fica só o acabamento, que cabe.
    [carta("pokemon", "Pikachu Alternate Art", "025", "MEW", "Alternate Art Foil"), "Pikachu Alternate Art 025 Foil – 151 – Pokémon | Collecta"],
    // "Parallelogram" não é "Parallel": a versão fica.
    [carta("onepiece", "Nami Parallelogram", "OP01-016", "OP01", "Parallel"), "Nami Parallelogram OP01-016 Parallel – One Piece"],
  ];
  for (const [item, esperado] of casos) {
    const t = cardTitle(item);
    assert.equal(t, esperado);
    assert.ok(vezes(t, "Alternate Art") <= 1, t);
  }
  for (const s of todas) {
    const t = cardTitle(s);
    assert.ok(vezes(t, "Alternate Art") <= 1, t);
    assert.ok(vezes(t, "Parallel") <= 1, t);
  }
});

test("G1042.2: o número entre parênteses que já está no código sai; a parte que não é número fica", () => {
  assert.equal(cardTitle(porNome("Portgas.D.Ace (118) (Alternate Art)", "OP16-118-AA")), "Portgas.D.Ace OP16-118-AA Alternate Art – One Piece");
  assert.equal(cardTitle(carta("onepiece", "Monkey.D.Luffy (015)", "OP12-015-AA", "OP12", "Alternate Art")), "Monkey.D.Luffy OP12-015-AA Alternate Art – One Piece");
  // De outra coleção, "(OP14)" diz de onde a carta veio: não é o número.
  assert.equal(cardTitle(carta("onepiece", "Dracule Mihawk (OP14)", "OP14-020-MP", "PRB01", "")), "Dracule Mihawk OP14-020-MP OP14 – PRB01 – One Piece");
});

test("G1042.3: Foil e Normal são acabamento e saem antes da coleção; a versão fica", () => {
  assert.equal(cardTitle(carta("pokemon", "Caterpie", "172", "MEW", "Normal")), "Caterpie 172 Normal – 151 – Pokémon | Collecta");
  const longa = carta("riftbound", "Irelia - Graceful Nome Muito Mais Comprido Teste", "141A", "SFD", "Alternate Art Foil");
  assert.equal(cardTitle(longa), "Irelia - Graceful Nome Muito Mais Comprido Teste 141A Alternate Art – Riftbound");
  const normal = carta("pokemon", "Caterpie Nome Bem Comprido de Teste Para Cortar", "172", "MEW", "Normal Reverse Holo");
  assert.equal(cardTitle(normal), "Caterpie Nome Bem Comprido de Teste Para Cortar 172 Reverse Holo – Pokémon");
  // Só a palavra inteira é acabamento: "Foil-Stamped" é versão.
  const carimbo = carta("pokemon", "Pikachu Nome Bem Comprido de Teste Para Cortar", "025", "MEW", "Foil-Stamped Promo");
  assert.equal(cardTitle(carimbo), "Pikachu Nome Bem Comprido de Teste Para Cortar 025 Foil-Stamped Promo – Pokémon");
  assert.equal(cardTitle(porNome("Iceburg", "OP18-061")), "Iceburg OP18-061 – The Dominance of God – One Piece");
});

test("G1042.4: \"3 cartas\" é quantidade, não versão", () => {
  const kits = todas.filter((s) => /\(3 cartas\)/.test(s.name));
  assert.ok(kits.length >= 2);
  for (const kit of kits) {
    assert.ok(!cardTitle(kit).includes("cartas"), cardTitle(kit));
  }
  const alola = porNome("Parceiros Iniciais 30 Anos Alola: Rowlet, Litten, Popplio (3 cartas)", "119-121");
  assert.equal(cardTitle(alola), "Parceiros Iniciais 30 Anos Alola: Rowlet, Litten, Popplio 119-121 JP – Pokémon");
  const longo = carta("pokemon", "Pikachu Nome Bem Comprido de Teste Para Cortar", "025", "MEW", "Alternate Art 3 cartas");
  assert.equal(cardTitle(longo), "Pikachu Nome Bem Comprido de Teste Para Cortar 025 Alternate Art – Pokémon");
});

test("G1042.5: sem preço no title", () => {
  const caro = { ...porNome("Monkey.D.Luffy (Alternate Art)", "OP12-015-AA"), price: 1234.5 };
  assert.equal(cardTitle(caro), "Monkey.D.Luffy OP12-015-AA Alternate Art – One Piece");
  for (const s of todas) {
    assert.ok(!/R\$|\d+,\d\d\b/.test(cardTitle(s)), cardTitle(s));
  }
});

test("G1042.6: nenhum title repetido entre cartas diferentes; as 3 Sleeptids OP18-093 ficam distintas", () => {
  const vistos = new Map();
  for (const s of todas) {
    const t = cardTitle(s);
    assert.ok(!vistos.has(t), `${t}: ${vistos.get(t)} e ${s.slug}`);
    vistos.set(t, s.slug);
  }
  const sleeptids = todas.filter((s) => s.name.startsWith("Sleeptids") && s.number === "OP18-093");
  assert.equal(sleeptids.length, 3);
  assert.deepEqual(sleeptids.map(cardTitle).sort(), [
    "Sleeptids OP18-093 ...That Terrifies the Children Most!!! – One Piece",
    "Sleeptids OP18-093 These Things Are a Vision of the World... – One Piece",
    "Sleeptids OP18-093 – The Dominance of God – One Piece",
  ]);
});

test("G1042.7: carta sem versão mantém o title da base", () => {
  const casos = [
    [porNome("Monkey.D.Luffy (119)", "OP15-119"), "Monkey.D.Luffy OP15-119 – One Piece"],
    [porNome("Portgas.D.Ace (118)", "OP16-118"), "Portgas.D.Ace OP16-118 – The Time of Battle – One Piece"],
    [porNome("Caterpie", "172"), "Caterpie 172 Foil JP – 151 – Pokémon | Collecta"],
    [porNome("Sleeptids", "OP18-093"), "Sleeptids OP18-093 – The Dominance of God – One Piece"],
    [porSlug("riftbound-sacred-protector-129-nm"), "Sacred Protector 129 – Vendetta – Riftbound | Collecta"],
  ];
  for (const [item, esperado] of casos) {
    assert.equal(cardTitle(item), esperado);
  }
});
