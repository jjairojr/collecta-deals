import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import "./hooks.mjs";

const { singlesDescription, sealedTitle, sealedDescription, sealedStock, gradedTitle, gradedDescription, graderWords, gradeWords } =
  await import("../lib/stock-words.ts");
const { SEM_JUROS } = await import("../lib/payment.ts");
const { SEALED_SHELVES } = await import("../lib/sealed-guide.ts");
const { stockCount } = await import("../lib/preorder.ts");

const carta = (gameLabel) => ({ gameLabel });
const selado = (name, shipsFrom) => ({ name, shipsFrom });
const slab = (grade) => ({ grade });

const riftbound = [selado("Booster Box Radiance"), selado("Case Radiance"), selado("Booster Box Radiance")];

test("cartas avulsas: só os jogos que existem em estoque, do maior para o menor", () => {
  const estoque = [carta("Riftbound"), carta("Pokémon"), carta("Pokémon"), carta("One Piece"), carta("Riftbound"), carta("Pokémon")];
  const texto = singlesDescription(estoque);
  assert.match(texto, /^6 cartas avulsas de Pokémon, Riftbound e One Piece em estoque/);
  assert.doesNotMatch(texto, /Lorcana|Gundam/);
  assert.match(singlesDescription(estoque, 2), /^Página 2 do catálogo de 6 cartas avulsas de Pokémon, Riftbound e One Piece na Collecta/);
  assert.match(singlesDescription([carta("Gundam")]), /^1 carta avulsa de Gundam em estoque/);
});

test("selados de Riftbound: sem ETB, blister nem deck", () => {
  assert.equal(sealedTitle("Riftbound", riftbound), "Selados Riftbound: booster box e case");
  assert.match(sealedDescription("Riftbound", riftbound), /^3 produtos selados de Riftbound em estoque na Collecta: booster box e case, com lacre original\./);
  assert.doesNotMatch(sealedDescription("Riftbound", riftbound), /ETB|blister|deck/i);
});

test("selados de One Piece: kit não vira box de coleção e booster box não vira booster", () => {
  const lista = [selado("Booster Box One Piece OP18"), selado("(JAP) Kit Colecionável - Base Shop"), selado("(ING) Deck Inicial - ST-36"), selado("Playmat Luffy")];
  assert.equal(sealedStock("One Piece", lista), "4 produtos selados de One Piece em estoque: booster box, deck, kit colecionável e outros itens");
  assert.match(sealedStock("One Piece", [selado("Booster One Piece OP18")]), /: booster$/);
  assert.equal(sealedStock("One Piece", [selado("Playmat Luffy")]), "1 produto selado de One Piece em estoque");
});

test("pré-venda não conta como estoque", () => {
  assert.equal(sealedStock("Pokémon", [selado("Blister X"), selado("Blister Y", "2027-01-20")]), "1 produto selado de Pokémon em estoque e 1 em pré-venda: blister");
});

test("graduadas: só as graduadoras à venda", () => {
  const psa = [slab("PSA 10"), slab("PSA 10")];
  assert.equal(gradedTitle("Pokémon", psa), "Cartas Pokémon graduadas: slabs PSA 10");
  assert.match(gradedDescription("Pokémon", psa), /^2 cartas Pokémon graduadas: slabs PSA 10 com foto real/);
  assert.doesNotMatch(gradedDescription("Pokémon", psa), /BGS|CGC|outras/);
  assert.equal(graderWords([...psa, slab("CGC 9.5")]), "PSA e CGC");
  assert.match(gradedDescription("Riftbound", [slab("BGS 9.5")]), /^1 carta Riftbound graduada: slab BGS 9\.5 com foto real/);
});

/* ── G1123: as notas do estoque no title e na description ─────────────────── */

const slabs = (grade, n) => Array.from({ length: n }, () => slab(grade));
const END = `Pix ou cartão em até 6x${SEM_JUROS}, envio para todo o Brasil ou retirada em Goiânia.`;
const END_SHORT = `Pix ou cartão em até 6x${SEM_JUROS} e envio para todo o Brasil.`;
const G1123_CASES = [
  ["Pokémon", [...slabs("PSA 10", 44), ...slabs("PSA 9", 5)]],
  ["Pokémon", slabs("PSA 10", 3)],
  ["Pokémon", [slab("PSA 7"), slab("PSA 8"), slab("PSA 9"), slab("PSA 10")]],
  ["Pokémon", [slab("PSA 10"), slab("BGS 9.5"), slab("CGC 10"), slab("SGC 10")]],
  ["Pokémon", [slab("PSA 10")]],
  ["One Piece", [slab("PSA 10"), slab("PSA 9"), slab("CGC 10")]],
  ["One Piece", [...slabs("PSA 10", 140), ...slabs("BGS 9.5", 5), ...slabs("CGC 9.5", 4)]],
  ["Magic: The Gathering", [...slabs("PSA 10", 140), ...slabs("BGS 9.5", 5), ...slabs("CGC 9.5", 4)]],
];

test("G1123: 44 PSA 10 + 5 PSA 9 dá o title e a description do Designer", () => {
  const estoque = G1123_CASES[0][1];
  assert.equal(gradedTitle("Pokémon", estoque), "Cartas Pokémon graduadas: slabs PSA 10 e PSA 9");
  assert.equal(`${gradedTitle("Pokémon", estoque)} — Collecta`.length, 57);
  assert.equal(
    gradedDescription("Pokémon", estoque),
    `49 cartas Pokémon graduadas: slabs PSA 10 e PSA 9 com foto real. ${END}`,
  );
  if (SEM_JUROS) {
    assert.equal(gradedDescription("Pokémon", estoque).length, 148);
  }
  // A graduadora vem na frente de cada nota, da maior para a menor, venha a lista em que ordem vier.
  assert.equal(gradeWords([slab("PSA 9"), slab("PSA 10"), slab("PSA 10")]), "PSA 10 e PSA 9");
});

test("G1123: só PSA 10 dá \"slabs PSA 10\"; a nota sai como no cadastro", () => {
  assert.equal(gradedTitle("Pokémon", G1123_CASES[1][1]), "Cartas Pokémon graduadas: slabs PSA 10");
  assert.equal(gradeWords([slab("PSA 10 GEM MT"), slab("psa 9")]), "PSA 10 e PSA 9");
  assert.equal(gradeWords([slab("BGS 9.5"), slab("BGS 9.5")]), "BGS 9.5");
});

test("G1123: 3 notas ou mais da mesma graduadora viram faixa; 2 notas não", () => {
  assert.equal(gradedTitle("Pokémon", G1123_CASES[2][1]), "Cartas Pokémon graduadas: slabs PSA 7 a 10");
  assert.equal(gradeWords([slab("PSA 10"), slab("PSA 9"), slab("PSA 8")]), "PSA 8 a 10");
  assert.equal(gradeWords([slab("PSA 7"), slab("PSA 10")]), "PSA 10 e PSA 7");
  assert.equal(gradeWords([...slabs("CGC 10", 3), slab("PSA 8"), slab("PSA 9"), slab("PSA 10")]), "CGC 10 e PSA 8 a 10");
});

test("G1123: mais de 3 itens, nota sem número ou title acima de 60 voltam a só a graduadora", () => {
  assert.equal(gradedTitle("Pokémon", G1123_CASES[3][1]), "Cartas Pokémon graduadas: slabs PSA, BGS, CGC e SGC");
  assert.match(gradedDescription("Pokémon", G1123_CASES[3][1]), /: slabs PSA, BGS, CGC e SGC com foto real\./);
  assert.equal(gradeWords([slab("PSA 10"), slab("PSA 9"), slab("CGC 10"), slab("CGC 9")]), null);
  assert.equal(gradedTitle("Pokémon", [slab("BGS 9.5 Black Label")]), "Cartas Pokémon graduadas: slab BGS");
  const longo = [slab("PSA 8.5"), slab("PSA 9"), slab("PSA 9.5"), slab("BGS 9.5"), slab("CGC 9.5")];
  assert.equal(gradeWords(longo), "PSA 8.5 a 9.5, BGS 9.5 e CGC 9.5");
  assert.equal(gradedTitle("One Piece", longo), "Cartas One Piece graduadas: slabs PSA, BGS e CGC");
});

test("G1123: 1 slab fica no singular", () => {
  assert.equal(gradedTitle("Pokémon", G1123_CASES[4][1]), "Cartas Pokémon graduadas: slab PSA 10");
  assert.equal(gradedDescription("Pokémon", G1123_CASES[4][1]), `1 carta Pokémon graduada: slab PSA 10 com foto real. ${END}`);
});

test("G1123: nenhuma description passa de 155; primeiro sai a retirada, depois as notas", () => {
  for (const [jogo, estoque] of G1123_CASES) {
    const texto = gradedDescription(jogo, estoque);
    assert.ok(texto.length <= 155, `${texto.length}: ${texto}`);
    assert.match(texto, new RegExp(`em até 6x${SEM_JUROS}`));
  }
  // Magic tem nome longo: sem a retirada, as notas ainda cabem.
  assert.equal(
    gradedDescription("Magic: The Gathering", G1123_CASES[7][1]),
    `149 cartas Magic: The Gathering graduadas: slabs PSA 10, BGS 9.5 e CGC 9.5 com foto real. ${END_SHORT}`,
  );
  // Nem sem a retirada cabe: as notas voltam a ser só a graduadora, e o parcelamento fica.
  const jogo = "Jogo de Nome Muito Longo para Testar";
  assert.equal(
    gradedDescription(jogo, G1123_CASES[7][1]),
    `149 cartas ${jogo} graduadas: slabs PSA, BGS e CGC com foto real. ${END_SHORT}`,
  );
});

test("G1123: 155 caracteres cabem inteiros; 156 já perdem a retirada", () => {
  const inteira = (jogo) => `1 carta ${jogo} graduada: slab PSA 10 com foto real. ${END}`;
  const fixo = inteira("").length;
  const com155 = "J".repeat(155 - fixo);
  const com156 = "J".repeat(156 - fixo);
  assert.equal(gradedDescription(com155, [slab("PSA 10")]), inteira(com155));
  assert.equal(gradedDescription(com155, [slab("PSA 10")]).length, 155);
  assert.equal(gradedDescription(com156, [slab("PSA 10")]), `1 carta ${com156} graduada: slab PSA 10 com foto real. ${END_SHORT}`);
});

test("G1123: estoque zerado, página 2 e h1 ficam iguais", () => {
  assert.equal(gradedTitle("Pokémon", []), "Cartas Pokémon graduadas");
  assert.equal(gradedDescription("Pokémon", []), `Nenhuma carta Pokémon graduada em estoque agora na Collecta. ${END}`);
  const raiz = new URL("../", import.meta.url);
  const pagina = readFileSync(new URL("app/graduadas/[jogo]/pagina/[n]/page.tsx", raiz), "utf8");
  assert.doesNotMatch(pagina, /gradedTitle|gradedDescription|gradeWords/);
  assert.match(pagina, /title: `Cartas \$\{name\} graduadas — página \$\{page\}`/);
  const primeira = readFileSync(new URL("app/graduadas/[jogo]/page.tsx", raiz), "utf8");
  assert.match(primeira, /title: gradedTitle\(name, slabs\),\n\s+description: gradedDescription\(name, slabs\),/);
  assert.doesNotMatch(primeira, /gradeWords/);
});

test("estoque vazio: nada é prometido", () => {
  for (const texto of [singlesDescription([]), sealedDescription("Gundam", []), gradedDescription("Gundam", [])]) {
    assert.match(texto, /[Nn]enhum/);
    assert.doesNotMatch(texto, /booster|ETB|blister|deck|PSA|BGS|CGC|Lorcana|undefined|\b0 /i);
  }
  assert.equal(sealedStock("Gundam", []), null);
  assert.equal(sealedTitle("Gundam", []), "Selados Gundam");
  assert.equal(gradedTitle("Gundam", []), "Cartas Gundam graduadas");
});

test("prateleiras: a contagem lê como frase", () => {
  const japones = SEALED_SHELVES.find((s) => s.game === "pokemon" && s.slug === "japones");
  assert.equal(stockCount(Array(6).fill(selado("x")), ...japones.count), "6 selados Pokémon em japonês em estoque");
  assert.equal(stockCount([selado("x")], ...japones.count), "1 selado Pokémon em japonês em estoque");
  for (const s of SEALED_SHELVES) {
    assert.equal(s.count.length, 2, s.slug);
  }
});

test("textos fixos: só os jogos que a loja vende; Lorcana e Gundam ficam onde são regra de sleeve ou cadastro", async () => {
  const { STORE_GAMES } = await import("../lib/store.ts");
  assert.equal(STORE_GAMES, "Pokémon, One Piece Card Game e Riftbound");
  const raiz = new URL("../", import.meta.url);
  const citam = ["app", "components", "lib"]
    .flatMap((pasta) => readdirSync(new URL(pasta, raiz), { recursive: true }).map((f) => `${pasta}/${f}`))
    .filter((f) => /\.tsx?$/.test(f) && /lorcana|gundam/i.test(readFileSync(new URL(f, raiz), "utf8")));
  assert.deepEqual(citam.sort(), [
    "lib/accessory-guide.ts", // o tamanho standard de sleeve serve nesses jogos
    "lib/games.ts", // nome e cor, se um dia entrar em estoque
    "lib/guides.ts", // o mesmo tamanho de sleeve
    "lib/product-id.ts", // fabricante, para o Google
    "lib/referral.ts", // app de organizar coleção, não é venda
    "lib/stock-words.ts", // comentário
    "lib/store.ts", // comentário
    "lib/types.ts", // comentário
  ]);
  const { GAME_BLURB } = await import("../lib/games.ts");
  assert.deepEqual(Object.keys(GAME_BLURB), ["pokemon", "onepiece", "riftbound"]);
  for (const f of ["app/page.tsx", "app/sobre/page.tsx", "app/loja/page.tsx", "lib/llms.ts"]) {
    assert.match(readFileSync(new URL(f, raiz), "utf8"), /\{STORE_GAMES\}/, f);
  }
});
