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
  const longa = carta("riftbound", "Irelia - Graceful Nome Mais Comprido", "141A", "SFD", "Alternate Art Foil");
  assert.equal(cardTitle(longa), "Irelia - Graceful Nome Mais Comprido 141A Alternate Art – Riftbound");
  const normal = carta("pokemon", "Caterpie Nome Bem Comprido de Teste", "172", "MEW", "Normal Reverse Holo");
  assert.equal(cardTitle(normal), "Caterpie Nome Bem Comprido de Teste 172 Reverse Holo – 151 – Pokémon");
  // Só a palavra inteira é acabamento: "Foil-Stamped" é versão.
  const carimbo = carta("pokemon", "Pikachu Nome Bem Comprido de Teste", "025", "MEW", "Foil-Stamped Promo");
  assert.equal(cardTitle(carimbo), "Pikachu Nome Bem Comprido de Teste 025 Foil-Stamped Promo – Pokémon");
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
  const longo = carta("pokemon", "Pikachu Nome Bem Comprido de Teste", "025", "MEW", "Alternate Art 3 cartas");
  assert.equal(cardTitle(longo), "Pikachu Nome Bem Comprido de Teste 025 Alternate Art – 151 – Pokémon");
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

test("G1042.8: no One Piece, title que passa de 72 perde o \" – One Piece\" do fim; até 72 fica", () => {
  const pack = (name) => carta("onepiece", name, "OP15-075-BS", "OP15", "Winner Pack 2026 Vol. 9 Teste Longo");
  assert.equal(cardTitle(pack("Capitão Inve")), "Capitão Inve OP15-075-BS Winner Pack 2026 Vol. 9 Teste Longo – One Piece");
  assert.equal(cardTitle(pack("Capitão Inve")).length, 72);
  assert.equal(cardTitle(pack("Capitão Inven")), "Capitão Inven OP15-075-BS Winner Pack 2026 Vol. 9 Teste Longo");
  const premium = carta("onepiece", "Capitão", "OP15-075-BS", "OP15", "Premium Card Collection -Best Selection Vol. 9-");
  assert.equal(cardTitle(premium), "Capitão OP15-075-BS Premium Card Collection -Best Selection Vol. 9-");
  // Código de outra coleção (OP06 na PRB2): o código ainda diz o jogo.
  const outra = carta("onepiece", "Capitão Inventado", "OP06-115-AA", "PRB2", "Alternate Art Coleção de Teste Longa");
  assert.equal(cardTitle(outra), "Capitão Inventado OP06-115-AA Alternate Art Coleção de Teste Longa");
  // Nos outros jogos o número não diz o jogo: o jogo fica. Sem versão, o title é o de antes,
  // mesmo passando de 72.
  const parceiros = carta("pokemon", "Parceiros Inventados 30 Anos Teste: Um, Dois, Três, Quatro (3 cartas)", "201-203", "M-P", "JP");
  assert.equal(cardTitle(parceiros), "Parceiros Inventados 30 Anos Teste: Um, Dois, Três, Quatro 201-203 JP – Pokémon");
  const campea = carta("riftbound", "Campeã Inventada - Nome de Teste", "141A", "SFD", "Alternate Art");
  assert.equal(cardTitle(campea), "Campeã Inventada - Nome de Teste 141A Alternate Art – Riftbound");
  for (const s of todas.filter((c) => c.game === "onepiece")) {
    const t = cardTitle(s);
    assert.ok(t.length <= 72 || !t.endsWith(" – One Piece"), t);
  }
});

test("G1042.9: \"(Inglês)\" no nome fica como versão e não troca o nome da coleção pela sigla", () => {
  assert.equal(cardTitle(carta("pokemon", "Mega Inventado ex (Inglês)", "048/084", "PBL")), "Mega Inventado ex 048/084 Inglês – Escuridão Absoluta – Pokémon");
  assert.equal(cardTitle(carta("pokemon", "Mega Inventado ex (Ingles)", "048/084", "PBL")), "Mega Inventado ex 048/084 Ingles – Escuridão Absoluta – Pokémon");
  assert.equal(cardTitle(carta("pokemon", "Inventado (Inglês)", "088", "PBL")), "Inventado 088 Inglês – Escuridão Absoluta – Pokémon");
  // Quando já cabe com a coleção, nada muda: a marca fica.
  assert.equal(cardTitle(carta("pokemon", "Mew (Inglês)", "001", "PBL")), "Mew 001 Inglês – Escuridão Absoluta – Pokémon | Collecta");
  // Sem o "Inglês" o nome já não cabia: segue a regra de corte.
  assert.equal(cardTitle(carta("pokemon", "Mega Inventado ex Nome Bem Mais Comprido (Inglês)", "048/084", "PBL")), "Mega Inventado ex Nome Bem Mais Comprido 048/084 Inglês – Pokémon");
  // CEO 24/12 (regra A): com a versão, o nome da coleção só vira a sigla acima de 72.
  assert.equal(cardTitle(carta("pokemon", "Mega Inventado ex Teste (Inglês)", "048/084", "PBL")), "Mega Inventado ex Teste 048/084 Inglês – Escuridão Absoluta – Pokémon");
  assert.equal(cardTitle(carta("pokemon", "Mega Inventado ex", "048/084", "PBL", "Special Art")), "Mega Inventado ex 048/084 Special Art – Escuridão Absoluta – Pokémon");
  assert.equal(cardTitle(carta("pokemon", "Mega Inventado ex", "048/084", "PBL")), "Mega Inventado ex 048/084 – Escuridão Absoluta – Pokémon");
});

test("G1042.10: com a versão, o nome da coleção só vira a sigla acima de 72; sem versão também (G1090)", () => {
  const ingles = (name) => cardTitle(carta("pokemon", `${name} (Inglês)`, "048/084", "PBL"));
  assert.equal(ingles("Mega Inventado ex Teste Um"), "Mega Inventado ex Teste Um 048/084 Inglês – Escuridão Absoluta – Pokémon");
  assert.equal(ingles("Mega Inventado ex Teste Um").length, 72);
  assert.equal(ingles("Mega Inventado ex Teste Um2"), "Mega Inventado ex Teste Um2 048/084 Inglês – PBL – Pokémon");
  // G1090: sem versão, o nome da coleção vale como a versão e também fica até 72.
  assert.equal(cardTitle(carta("pokemon", "Mega Inventado ex Teste", "048/084", "PBL")), "Mega Inventado ex Teste 048/084 – Escuridão Absoluta – Pokémon");
  const semVersao = carta("pokemon", "Pikachu Inventado de Teste Longo Para Passar o Teto Total", "025", "MEW");
  assert.equal(cardTitle(semVersao), "Pikachu Inventado de Teste Longo Para Passar o Teto Total 025 – Pokémon");
});

test("G1042.11: passou de 72 e ficou maior que o de antes, fica o de antes", () => {
  // Os 3 de One Piece ficam como estão no ar.
  const op = (name, number, variant) => cardTitle(carta("onepiece", name, number, "OP13", variant));
  const casos = [
    [op("If I Bowed Down to Power, What's the Point in Living?", "OP13-057", "3rd Anniversary Treasure Campaign Pack"), "If I Bowed Down to Power, What's the Point in Living? OP13-057 – One Piece"],
    [op("Because the Side of Justice Will Be Whichever Side Wins!!", "OP05-037-WP", "Winner Pack 2025 Vol. 4"), "Because the Side of Justice Will Be Whichever Side Wins!! OP05-037-WP – One Piece"],
    [op("Because the Side of Justice Will Be Whichever Side Wins!!", "OP05-037", "Winner Pack 2025 Vol. 4 Foil"), "Because the Side of Justice Will Be Whichever Side Wins!! OP05-037 – One Piece"],
  ];
  for (const [t, esperado] of casos) assert.equal(t, esperado);
  assert.deepEqual(casos.map(([t]) => t.length), [74, 81, 78]);
  // Até 72 a versão fica; com 73 fica o de antes.
  const campea = (name) => cardTitle(carta("riftbound", name, "141A", "SFD", "Alternate Art"));
  assert.equal(campea("Campeã Inventada - Nome de Teste Para Tet"), "Campeã Inventada - Nome de Teste Para Tet 141A Alternate Art – Riftbound");
  assert.equal(campea("Campeã Inventada - Nome de Teste Para Tet").length, 72);
  assert.equal(campea("Campeã Inventada - Nome de Teste Para Teto"), "Campeã Inventada - Nome de Teste Para Teto 141A – Riftbound");
  // Mesmo menor que o de antes, o title novo não passa de 72: fica o de antes.
  const capitao = (variant) => cardTitle(carta("onepiece", "Capitão Inventado de Teste Com Nome Bem Comprido Para o Teto", "OP05-037", "OP05", variant));
  assert.equal(capitao("Parallel"), "Capitão Inventado de Teste Com Nome Bem Comprido Para o Teto OP05-037 – One Piece");
  assert.equal(capitao("Parallel").length, 81);
  assert.equal(capitao(""), "Capitão Inventado de Teste Com Nome Bem Comprido Para o Teto OP05-037");
  // Em todo o catálogo, o title só passa de 72 quando o sem versão também passa.
  for (const s of todas) {
    const t = cardTitle(s);
    assert.ok(t.length <= 72 || cardTitle({ ...s, variant: "" }).length > 72, t);
  }
});
