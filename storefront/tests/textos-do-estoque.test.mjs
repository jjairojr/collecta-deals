import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import "./hooks.mjs";

const { singlesDescription, sealedTitle, sealedDescription, sealedStock, gradedTitle, gradedDescription, graderWords } =
  await import("../lib/stock-words.ts");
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
  assert.equal(gradedTitle("Pokémon", psa), "Cartas Pokémon graduadas: slabs PSA");
  assert.match(gradedDescription("Pokémon", psa), /^2 cartas Pokémon graduadas em estoque na Collecta: slabs PSA, com foto real/);
  assert.doesNotMatch(gradedDescription("Pokémon", psa), /BGS|CGC|outras/);
  assert.equal(graderWords([...psa, slab("CGC 9.5")]), "PSA e CGC");
  assert.match(gradedDescription("Riftbound", [slab("BGS 9.5")]), /^1 carta Riftbound graduada em estoque/);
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
    "lib/missing-game.ts", // a busca de um jogo que a loja não tem (G1033)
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
