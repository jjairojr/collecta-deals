import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

// G1028 A1 e A2, da revisão do Designer (review/design.md, "G1018 revisão"). Só dado inventado.
// A1: o nome que já diz quantos pacotes vêm não ganha "(N pacotes)".
// A2: o jogo só sai do título quando isso faz caber em 60; se nem assim cabe, ele fica.
process.env.STOREFRONT_API = "https://teste.invalid";
process.env.STOREFRONT_TOKEN = "teste";

const { sealedPacks, sealedProductTitle, TITLE_MAX } = await import("../lib/titles.ts");
const { contentsOf } = await import("../lib/sealed-guide.ts");

const pokemon = (name, over = {}) => ({ game: "pokemon", gameLabel: "Pokémon", language: "Português", name, ...over });
const onepiece = (name) => ({ game: "onepiece", gameLabel: "One Piece", language: "Inglês", name });
const titulo = (s) => sealedProductTitle(s).absolute;
const pacotesDoTexto = (s) => /^(\d+) pacotes?\b/i.exec(contentsOf(s) ?? "")?.[1];

test("G1028.A1: Triplo, Quádruplo e Unitário já dizem os pacotes", () => {
  for (const [name, n] of [
    ["Blister Triplo - Reinado Delta - Bicho Inventado", "3"],
    ["Blister Quádruplo - Reinado Delta - Bicho Inventado", "4"],
    ["Blister Quadruplo - Reinado Delta - Bicho Inventado", "4"],
    ["Blister Unitário - Reinado Delta", "1"],
  ]) {
    const s = pokemon(name);
    assert.equal(pacotesDoTexto(s), n, `${name}: o O que vem tem ${n}`);
    assert.equal(sealedPacks(s), "", name);
    assert.ok(!/\(\d+ pacotes?\)/.test(titulo(s)), titulo(s));
  }
});

test("G1028.A1: a palavra do número só vale com o número certo", () => {
  // O "O que vem" diz 18; "Triplo" no nome não apaga um número que não é 3.
  const s = pokemon("Combo de Pacotes - Reinado Delta - Edição Triplo Inventada");
  assert.equal(pacotesDoTexto(s), "18");
  assert.equal(sealedPacks(s), "(18 pacotes)");
});

test("G1028.A1: \"Booster …\" é 1 pacote; Booster Box e Booster Bundle seguem com o número", () => {
  const pacote = pokemon("Booster coleção de 30 Anos Japonês Inventado", { language: undefined });
  assert.equal(pacotesDoTexto(pacote), "1");
  assert.equal(sealedPacks(pacote), "");
  assert.ok(!titulo(pacote).includes("(1 pacote)"), titulo(pacote));

  const bundle = pokemon("Booster Bundle coleção de 30 Anos Japonês Inventado", { language: undefined });
  assert.equal(pacotesDoTexto(bundle), "1");
  assert.equal(sealedPacks(bundle), "(1 pacote)");

  // O nome da página (headline) é o que se lê: "Booster Box" não é 1 pacote.
  const box = { ...pacote, headline: "Booster Box coleção de 30 Anos Japonês Inventado" };
  assert.equal(sealedPacks(box), "(1 pacote)");

  // "Booster …" só apaga o 1; outro número fica.
  const varios = pokemon("Booster Combo de Pacotes - Reinado Delta Inventado");
  assert.equal(pacotesDoTexto(varios), "18");
  assert.equal(sealedPacks(varios), "(18 pacotes)");

  const caixa = pokemon("Booster Box Reinado Delta Inventada");
  assert.equal(sealedPacks(caixa), "(36 pacotes)");
  assert.ok(titulo(caixa).includes("(36 pacotes)"), titulo(caixa));
});

test("G1028.A1: o combo segue com o número", () => {
  const combo = pokemon("Combo de Pacotes - Reinado Delta");
  assert.equal(sealedPacks(combo), "(18 pacotes)");
  assert.ok(titulo(combo).includes("(18 pacotes)"), titulo(combo));
});

test("G1028.A1: o Blister Unitário não ganha \"(1 pacote)\" nem perde o jogo", () => {
  assert.equal(titulo(pokemon("Blister Unitário - Reinado Delta")), "Blister Unitário - Reinado Delta · Pokémon | Collecta");
});

test("G1028.A2 (mudou na G1221): o jogo sai antes de cortar o nome; nome e pacotes inteiros, com a marca", () => {
  const nome = "Playmat Inventado Edição Limitada Vol. 9 - Cinco Sábios + Trono Vazio";
  assert.ok(nome.length > TITLE_MAX);
  // Sem o jogo e sem os traços; o nome fica inteiro e a marca fica no fim.
  assert.equal(titulo(onepiece(nome)), "Playmat Inventado Edição Limitada Vol. 9 Cinco Sábios + Trono Vazio | Collecta");
  // A série sai antes do nome; os pacotes ficam.
  const blister = pokemon("Blister Quádruplo Megaevolução 6 - Reinado Delta - Bicho Inventado Comprido");
  assert.ok(blister.name.length > TITLE_MAX);
  assert.equal(titulo(blister), "Blister Quádruplo Reinado Delta Bicho Inventado Comprido | Collecta");
  // O subtítulo da coleção sai depois do jogo.
  const sleeve = onepiece("Sleeve Oficial Edição de Teste Muito Mais Comprida OP18 The Dominance of God Azul Claro");
  assert.equal(titulo(sleeve), "Sleeve Oficial Edição de Teste Muito Mais Comprida OP18 Azul Claro | Collecta");
});

test("G1028.A2 (mudou na G1221): o jogo fica quando cabe em 60 com a marca", () => {
  const nome = "Kit Colecionável - Base Shop Inventada Card Collection V.1"; // 58
  assert.equal(nome.length, 58);
  // Sem o jogo não cabe: "Kit Colecionável - " vira "Kit ".
  assert.equal(titulo(onepiece(nome)), "Kit Base Shop Inventada Card Collection V.1 | Collecta");
  // Até 60 com o jogo, ele fica.
  const curto = "Kit Colecionável Inventado Vol.1";
  assert.equal(titulo(onepiece(curto)), `${curto} · One Piece | Collecta`);
});

test("G1028.A1: \"Duplo\" já diz 2 pacotes; \"Double Pack\" não", () => {
  const op = (name) => ({ ...onepiece(name), language: "Inglês" });
  const duplo = op("Gift Collection Duplo - Heroines Inventada");
  assert.equal(pacotesDoTexto(duplo), "2");
  assert.equal(sealedPacks(duplo), "");
  assert.ok(!/\(\d+ pacotes?\)/.test(titulo(duplo)), titulo(duplo));
  assert.equal(sealedPacks(op("Gift Collection DUPLO - Heroines Inventada")), "");

  // Em inglês, e em palavra maior, o número fica.
  for (const name of ["Gift Collection Double Pack - Heroines Inventada", "Gift Collection Duplos - Heroines Inventada", "Gift Collection Reduplo - Heroines Inventada"]) {
    assert.equal(pacotesDoTexto(op(name)), "2");
    assert.equal(sealedPacks(op(name)), "(2 pacotes)", name);
  }

  // "Duplo" não apaga um número que não é 2.
  const combo = pokemon("Combo de Pacotes - Reinado Delta - Edição Duplo Inventada");
  assert.equal(sealedPacks(combo), "(18 pacotes)");

  // O Double Pack DP-12 segue igual: o "O que vem" começa com "1 Double Pack".
  const dp = "Caixa Colecionável - Double Pack Set Vol.12 - DP-12 - The World's Strongest Warriors";
  assert.equal(sealedPacks(op(dp)), "");
  assert.equal(titulo(op(dp)), "Caixa Colecionável Double Pack Set Vol.12 DP-12 The World's Strongest Warriors | Collecta");
});
