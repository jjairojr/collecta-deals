// G923: nome das coleções japonesas de Pokémon no título e na descrição da carta.
// Formato e corte do Designer (review/design.md, "Rodada 21/12 noite · G918 e G923").
// Itens tirados do site no ar em 21/12 (nome, número, variante e coleção como no cadastro).
import "./hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { cardTitle, cardDescription, TITLE_MAX } = await import("../lib/titles.ts");
const { japaneseSet, setTitleName, setName, setLabel, setSlug } = await import("../lib/sets.ts");
const { SEM_JUROS } = await import("../lib/payment.ts");

const carta = (name, number, set, variant, condition = "NM") => ({
  game: "pokemon",
  gameLabel: "Pokémon",
  name,
  number,
  set,
  variant,
  condition,
});

const froslass = carta("Froslass (#104/101)", "104", "SV6", "Art Rare JP");
const absol = carta("Absol (#191/172)", "191", "S12A", "Art Rare JP");
const dustox = carta("Dustox", "195", "M2A", "Foil JP");
const kanto = carta("Parceiros Iniciais 30 Anos Kanto: Bulbasaur, Charmander, Squirtle (3 cartas)", "101-103", "M-P", "JP");
const dragonite = carta("Dragonite VSTAR", "293", "S-P", "Promo JP cert 4404", "PSA 10");
const cleffa = carta("Cleffa", "009", "S8A-P", "25th Anniversary Holo JP", "PSA 10");
const megaFroslass = carta("Mega Froslass ex", "233", "M2A", "Special Art Rare JP", "PSA 10");

test("G923: os 3 exemplos do Designer, letra por letra", () => {
  assert.equal(cardTitle(froslass), "Froslass 104/101 Art Rare japonesa – Transformation Mask");
  assert.equal(cardTitle(absol), "Absol 191/172 Art Rare japonesa – VSTAR Universe – Pokémon");
  assert.equal(cardTitle(dustox), "Dustox 195 Foil japonesa – MEGA Dream ex – Pokémon");
  for (const item of [froslass, absol, dustox]) {
    assert.ok(cardTitle(item).length <= TITLE_MAX, cardTitle(item));
  }
});

test("G923: corte do fim, nesta ordem: marca, Pokémon, variante", () => {
  // Cabe tudo: fica a marca.
  assert.equal(cardTitle(carta("Mew", "151", "SV7", "JP")), "Mew 151 japonesa – Stellar Miracle – Pokémon | Collecta");
  // Sem a marca passa (62): sai o Pokémon, a variante fica.
  assert.equal(cardTitle(carta("Pidgey", "118", "SV3", "Foil JP")), "Pidgey 118 Foil japonesa – Ruler of the Black Flame");
  // Sem a marca e sem o Pokémon ainda passa: sai a variante, a coleção fica inteira.
  assert.equal(cardTitle(megaFroslass), "Mega Froslass ex 233 japonesa – MEGA Dream ex");
  assert.equal(cardTitle(cleffa), "Cleffa 009 japonesa – Promo 25th Anniversary");
  // Coleção que já diz o jogo não repete "Pokémon".
  assert.equal(cardTitle(carta("Mew", "151", "SV2A", "JP")), "Mew 151 japonesa – Pokémon Card 151 | Collecta");
  for (const t of [cardTitle(megaFroslass), cardTitle(cleffa)]) {
    assert.doesNotMatch(t, /…|\.\.\./);
  }
});

test("G923: a coleção nunca sai, nem com nome longo", () => {
  const t = cardTitle(kanto);
  assert.equal(t, "Parceiros Iniciais 30 Anos Kanto: Bulbasaur, Charmander, Squirtle, pacote com 3 cartas japonesas – Promo M-P");
  assert.ok(t.endsWith(" – Promo M-P"));
});

test("G923: M-P é pacote; S-P e S8A-P têm nome curto no título", () => {
  // Designer (21/12, pacotes M-P): "{nome}, pacote com {n} cartas japonesas"; o 101-103 fica só na descrição.
  assert.match(cardTitle(kanto), /Squirtle, pacote com 3 cartas japonesas – /);
  assert.doesNotMatch(cardTitle(kanto), /101-103|japonesa –|\(3 cartas\)/);
  // Sem "(3 cartas)" no nome, a faixa 104-106 diz que são 3.
  assert.equal(
    cardTitle(carta("Parceiros Iniciais 30 Anos Johto: Chikorita, Cyndaquil, Totodile", "104-106", "M-P", "JP")),
    "Parceiros Iniciais 30 Anos Johto: Chikorita, Cyndaquil, Totodile, pacote com 3 cartas japonesas – Promo M-P",
  );
  // Nome que já diz "pacote": "{nome}, {n} cartas japonesas", com o corte de sempre.
  assert.equal(cardTitle(carta("Pacote Kanto", "101-103", "M-P", "JP")), "Pacote Kanto, 3 cartas japonesas – Promo M-P – Pokémon");
  // A variante do pacote fica fora do título e vai para a descrição.
  const foil = { ...carta("Pacote Kanto", "101-103", "M-P", "Foil (3 cartas) JP"), condition: "NM" };
  assert.equal(cardTitle(foil), "Pacote Kanto, 3 cartas japonesas – Promo M-P – Pokémon");
  assert.match(cardDescription(foil), /^Pacote Kanto 101-103 Foil, pacote com 3 cartas promocionais japonesas de Pokémon, /);
  // Carta avulsa da M-P não vira pacote.
  assert.equal(cardTitle(carta("Pikachu", "001", "M-P", "JP")), "Pikachu 001 japonesa – Promo M-P – Pokémon | Collecta");
  assert.equal(cardTitle(dragonite), "Dragonite VSTAR 293 Promo cert 4404 japonesa – Promo S-P");
});

test("G923: descrição com a variante, 'carta japonesa' e o nome oficial com a sigla", () => {
  const resto = `Em estoque, conferida uma a uma. Envio para todo o Brasil, Pix ou cartão em até 6x${SEM_JUROS}.`;
  assert.equal(cardDescription(froslass), `Froslass 104/101 Art Rare, carta japonesa de Pokémon, coleção Transformation Mask (SV6), condição NM. ${resto}`);
  // A variante que saiu do título fica na descrição.
  assert.match(cardDescription(megaFroslass), /^Mega Froslass ex 233 Special Art Rare, carta japonesa de Pokémon, coleção MEGA Dream ex \(M2A\), condição PSA 10\./);
  assert.equal(
    cardDescription(kanto),
    `Parceiros Iniciais 30 Anos Kanto: Bulbasaur, Charmander, Squirtle 101-103, pacote com 3 cartas promocionais japonesas de Pokémon, coleção M-P Promotional Cards (M-P), condição NM. ${resto.replace("conferida", "cartas conferidas")}`,
  );
  assert.match(cardDescription(dragonite), /, carta japonesa de Pokémon, coleção Sword & Shield Promos \(S-P\), condição PSA 10\./);
  assert.match(cardDescription(cleffa), /^Cleffa 009 25th Anniversary Holo, carta japonesa de Pokémon, coleção Promo Card Pack 25th Anniversary Edition \(S8A-P\), condição PSA 10\./);
  assert.match(cardDescription({ ...froslass, soldOut: true }), /^Froslass 104\/101 Art Rare, carta japonesa de Pokémon, coleção Transformation Mask \(SV6\), está esgotada na Collecta\./);
  assert.match(cardDescription({ ...kanto, soldOut: true }), /coleção M-P Promotional Cards \(M-P\), está esgotado na Collecta\./);
  for (const d of [cardDescription(froslass), cardDescription(kanto)]) {
    assert.doesNotMatch(d, /R\$|Preço/);
  }
});

test("G923: só as siglas confirmadas; o resto fica como antes", () => {
  const lista = "S12A M2A SV1V SV2D SV4K SV6 SV7 M2 M5 SV3 SV5A M1S M4 SV7A SV1S SV5M SV8 M1L M3 SV1A SV4M SV5K SV2A S10B S8A SV2P SV3A S11A S8B SV11B SV6A SM11B SV8A".split(" ");
  assert.equal(lista.length, 33);
  for (const code of [...lista, "M-P", "S-P", "S8A-P"]) {
    assert.ok(japaneseSet("pokemon", code), code);
  }
  for (const code of ["SV9", "SV9A", "SV10", "S8A-G", "MBG", "CLF", "CLL", "SVG", "CLK", "SV0D", "30C", "PRE", "SWSD"]) {
    assert.equal(japaneseSet("pokemon", code), undefined, code);
  }
  assert.equal(cardTitle(carta("Noibat (#111/100)", "111", "SV9", "Art Rare JP")), "Noibat 111/100 Art Rare JP – SV9 – Pokémon | Collecta");
  // Carta sem JP numa sigla da lista não vira "japonesa".
  assert.doesNotMatch(cardTitle(carta("Pikachu", "001", "SV6", "Foil")), /japonesa/);
  // Outro jogo com a mesma sigla não muda.
  assert.equal(japaneseSet("onepiece", "SV6"), undefined);
});

test("G923: endereço, página da coleção e busca não mudam", () => {
  assert.equal(setSlug("SV6"), "sv6");
  assert.equal(setSlug("M-P"), "m-p");
  assert.deepEqual(setTitleName("pokemon", "SV6"), { name: undefined, pt: false });
  assert.equal(setName("pokemon", "SV6"), undefined);
  assert.equal(setLabel("pokemon", "M-P"), "M-P");
  const pagina = readFileSync(new URL("../app/carta/[slug]/page.tsx", import.meta.url), "utf8");
  assert.match(pagina, /title: \{ absolute: cardTitle\(item\) \}/);
  assert.match(pagina, /description: cardDescription\(item\)/);
});
