import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { PIRATE_FLAG, buildBuyMessage, isSamePick, ligaLanguage, readPicks, refreshPrices, togglePick } =
  await vite.ssrLoadModule("/src/pickedCards.ts");

const pick = (game, set, number, name, priceBRL) => ({ game, set, number, name, priceBRL, lang: ligaLanguage(game) });
const zoro = pick("onepiece", "OP-01", "OP01-001", "Roronoa Zoro (OP01-001)", 100);
const luffy = pick("onepiece", "OP-16", "OP16-056", "Luffy", 33.4);
const pikachu = pick("pokemon", "SV1", "025", "Pikachu", 50);
const old = { set: "OP-01", number: "OP01-001", name: "Roronoa Zoro (OP01-001)", priceBRL: 100 };

const end = ["Compro unidade, lote ou coleção inteira.", "📩 Chama no DM ou responde aqui — fecho rápido e pago bem! 🔥"];
const message = (...lines) => [...lines, ...end].join("\n");
const brl = (v) => `R$ ${v}`;

test("One Piece em inglês: o texto é o de sempre, caractere por caractere", () => {
  assert.equal(
    buildBuyMessage([zoro, luffy], "onepiece"),
    message(
      `${PIRATE_FLAG} COMPRO CARTAS ONE PIECE TCG ${PIRATE_FLAG}`,
      "💸 Pago à vista no PIX, na hora!",
      "",
      "Tenho interesse nas seguintes cartas (NM / Inglês):",
      `• Roronoa Zoro (OP01-001) — ${brl(80)}`,
      `• Luffy (OP16-056) — ${brl(27)}`,
      "",
      `💰 Minha oferta: ${brl(107)} (valor negociável, podemos combinar!)`,
    ),
  );
});

test("a tela onde se copia não muda o jogo das cartas", () => {
  assert.equal(buildBuyMessage([zoro], "pokemon"), buildBuyMessage([zoro], "onepiece"));
});

test("Pokémon: jogo certo, sem bandeira de pirata e sem idioma, que não se sabe", () => {
  assert.equal(
    buildBuyMessage([pikachu], "pokemon"),
    message(
      "COMPRO CARTAS POKÉMON TCG",
      "💸 Pago à vista no PIX, na hora!",
      "",
      "Tenho interesse nas seguintes cartas (NM):",
      `• Pikachu (025) — ${brl(40)}`,
      "",
      `💰 Minha oferta: ${brl(40)} (valor negociável, podemos combinar!)`,
    ),
  );
});

test("dois jogos: os dois no título, cartas separadas e o idioma ao lado de quem tem", () => {
  assert.equal(
    buildBuyMessage([zoro, pikachu, luffy], "pokemon"),
    message(
      "COMPRO CARTAS ONE PIECE TCG E POKÉMON TCG",
      "💸 Pago à vista no PIX, na hora!",
      "",
      "Tenho interesse nas seguintes cartas (NM):",
      "",
      "One Piece:",
      `• Roronoa Zoro (OP01-001) · Inglês — ${brl(80)}`,
      `• Luffy (OP16-056) · Inglês — ${brl(27)}`,
      "",
      "Pokémon:",
      `• Pikachu (025) — ${brl(40)}`,
      "",
      `💰 Minha oferta: ${brl(147)} (valor negociável, podemos combinar!)`,
    ),
  );
});

test("três jogos com o mesmo idioma: frase geral, e título com vírgula e E", () => {
  const text = buildBuyMessage([zoro, pick("lorcana", "1", "42", "Elsa", 10), pick("gundam", "GD01", "GD01-001", "Gundam", 10)], "onepiece");
  assert.match(text, /^COMPRO CARTAS ONE PIECE TCG, LORCANA TCG E GUNDAM TCG\n/);
  assert.match(text, /\(NM \/ Inglês\):/);
  assert.doesNotMatch(text, /· Inglês/);
});

test("idiomas misturados no mesmo jogo: cada carta diz o seu, a frase geral não", () => {
  const text = buildBuyMessage([zoro, { ...luffy, lang: "Japonês" }, { ...luffy, number: "OP16-057", lang: undefined }], "onepiece");
  assert.match(text, /cartas \(NM\):/);
  assert.match(text, /Zoro \(OP01-001\) · Inglês —/);
  assert.match(text, /\(OP16-056\) · Japonês —/);
  assert.match(text, /\(OP16-057\) —/);
});

test("lista antiga, sem jogo: lê sem erro e sai sem jogo nem idioma", () => {
  const items = readPicks(JSON.stringify([old]));
  assert.equal(items.length, 1);
  assert.equal(
    buildBuyMessage(items, "onepiece"),
    message(
      "COMPRO CARTAS",
      "💸 Pago à vista no PIX, na hora!",
      "",
      "Tenho interesse nas seguintes cartas (NM):",
      `• Roronoa Zoro (OP01-001) — ${brl(80)}`,
      "",
      `💰 Minha oferta: ${brl(80)} (valor negociável, podemos combinar!)`,
    ),
  );
});

test("lista antiga com carta nova: título sem jogo, e só a nova diz o idioma", () => {
  const text = buildBuyMessage([...readPicks(JSON.stringify([old])), luffy], "onepiece");
  assert.match(text, /^COMPRO CARTAS\n/);
  assert.match(text, /cartas \(NM\):/);
  assert.match(text, /Zoro \(OP01-001\) — /);
  assert.match(text, /Luffy \(OP16-056\) · Inglês — /);
});

test("lista vazia: jogo da tela, e idioma só quando se sabe", () => {
  assert.equal(
    buildBuyMessage([], "onepiece"),
    message(
      `${PIRATE_FLAG} COMPRO CARTAS ONE PIECE TCG ${PIRATE_FLAG}`,
      "💸 Pago à vista no PIX, na hora!",
      "Tenho interesse nas cartas da imagem (NM / Inglês).",
    ),
  );
  assert.match(buildBuyMessage([], "pokemon"), /^COMPRO CARTAS POKÉMON TCG\n.*\nTenho interesse nas cartas da imagem \(NM\)\.\n/);
});

test("mesma coleção e número em dois jogos: duas escolhas, cada uma com o seu preço", () => {
  const a = pick("riftbound", "PROMO", "001", "Jinx", 10);
  const b = pick("lorcana", "PROMO", "001", "Elsa", 90);
  const both = togglePick(togglePick([], a), b);
  assert.equal(both.length, 2);
  const next = refreshPrices(both, [{ ...b, priceBRL: 100 }]);
  assert.deepEqual(next.map((c) => c.priceBRL), [10, 100]);
  assert.deepEqual(togglePick(next, b).map((c) => c.game), ["riftbound"]);
  assert.equal(refreshPrices(next, [{ ...b, priceBRL: 100 }]), next, "sem mudança, a mesma lista");
});

test("carta antiga aparece escolhida, sai com um clique e não pega preço de jogo nenhum", () => {
  const [item] = readPicks(JSON.stringify([old]));
  assert.ok(isSamePick(item, zoro));
  assert.deepEqual(togglePick([item], zoro), []);
  assert.equal(refreshPrices([item], [{ ...zoro, priceBRL: 999 }])[0].priceBRL, 100);
});

test("preço da MyP Cards não leva idioma, nem numa carta que já tinha", () => {
  const [item] = refreshPrices([zoro], [{ ...zoro, priceBRL: 70, lang: undefined }]);
  assert.equal(item.priceBRL, 70);
  assert.equal(item.lang, undefined);
});

test("lista guardada estragada não derruba a tela", () => {
  assert.deepEqual(readPicks("{"), []);
  assert.deepEqual(readPicks(null), []);
  assert.deepEqual(readPicks('[1, null, {"set": "a"}]'), []);
});
