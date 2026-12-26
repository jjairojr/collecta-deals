import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

const { collectionOf, collectionBySlug, contentsOf, liveCollections } = await import("../lib/sealed-guide.ts");

// Nome e idioma como o catálogo entrega: a etiqueta da Liga já virou idioma.
const item = (name, language, game = "pokemon") => ({ game, kind: "sealed", name, language, price: 1000 });

const COMBO = item("Combo de Pacotes - Celebração de 30 Anos", "Português");
const ETB = item("Coleção Treinador Avançado - Celebração de 30 Anos", "Inglês");
const ETB_PC = item("Coleção Treinador Avançado - Celebração de 30 Anos - Pokémon Center", "Inglês");
const BOOSTER_JP = item("Booster coleção de 30 Anos Japonês", undefined);
const BOX_JP = item("Booster Box Coleção 30 Anos Japonesa", undefined);

// Fonte de cada linha: conteudo-selados.md, só o que está "Confirmado".
const ESPERADO = [
  [BOOSTER_JP, "1 pacote com 6 cartas, todas foil, com 1 Energia Básica garantida. A coleção tem 30 tipos de Pikachu foil. Em japonês."],
  [
    BOX_JP,
    "20 pacotes com 6 cartas cada, 120 no total, todas foil. Em japonês.",
  ],
  [COMBO, "6 pacotes de booster com 6 cartas cada, 36 no total. Só os pacotes, sem acessórios."],
  [
    item("Caixa - Celebração de 30 Anos - Coleção com Pôster", "Português"),
    "3 pacotes de booster com 6 cartas cada, 3 cartas promocionais (Articuno, Zapdos e Moltres) e 1 pôster impresso dos dois lados.",
  ],
  [
    item("Blister Triplo - Celebração de 30 Anos - Coleção com Adesivos - Exeggutor de Alola", "Português"),
    "3 pacotes de booster com 6 cartas cada, 1 carta promocional foil do Exeggutor de Alola e 1 folha de adesivos.",
  ],
  [
    item("Blister Triplo - Celebração de 30 Anos - Coleção com Adesivos - Lucario", "Português"),
    "3 pacotes de booster com 6 cartas cada, 1 carta promocional foil do Lucario e 1 folha de adesivos.",
  ],
  [
    item("Baralho Pré Construído - Baralho Batalha de Celebração de 30 Anos - Espeon ex", "Português"),
    "Baralho pronto de 60 cartas, 1 carta promocional do Victini, caixa de baralho, contadores de dano e moeda. Não traz pacotes de booster.",
  ],
  [
    item("Baralho Pré Construído - Baralho Batalha de Celebração de 30 Anos - Umbreon ex", "Português"),
    "Baralho pronto de 60 cartas, 1 carta promocional do Zeraora, caixa de baralho, contadores de dano e moeda. Não traz pacotes de booster.",
  ],
  [
    ETB,
    // G1321: a lista oficial do pokemon.com, lida em 26/12/2026, com o código do TCG Live (CEO 26/12).
    "9 pacotes de booster 30th Celebration, 1 carta promo full-art com uma ilustração de 30 Nidorinas, 16 cartas de Energia Básica foil, 65 sleeves (protetores), 1 guia do jogador, 6 dados de contador de dano, 1 dado de cara ou coroa, 1 moeda de plástico, 1 caixa com 6 divisórias e 1 código do Pokémon TCG Live.",
  ],
  [
    item("Mini Lata - Celebração de 30 Anos", "Português"),
    "1 mini lata lacrada. A foto mostra o expositor; o preço é de 1 lata.",
  ],
];

test("os 10 selados de 30 anos dizem o que vem, cada um com o seu texto", () => {
  for (const [s, texto] of ESPERADO) {
    assert.equal(contentsOf(s), texto, s.name);
  }
});

test("o Combo de 30 Anos tem 6 pacotes, nunca 18; o das coleções principais continua com 18", () => {
  assert.match(contentsOf(COMBO), /^6 pacotes/);
  assert.doesNotMatch(contentsOf(COMBO), /18/);
  assert.match(contentsOf(item("Combo de Pacotes de Booster - Megaevolução 6 - Reinado Delta", "Português")), /^18 pacotes/);
});

test("a ETB Pokémon Center não herda o texto da ETB comum", () => {
  // G1321: ela tem a lista oficial dela, com 11 pacotes e as 2 promos.
  assert.equal(
    contentsOf(ETB_PC),
    "11 pacotes de booster 30th Celebration, 1 carta promo full-art foil da Nidorina com o logo da Pokémon Center, 1 carta promo full-art foil da Nidorina, 16 cartas de Energia Básica foil, 65 sleeves (protetores), 1 guia do jogador, 6 dados de contador de dano, 1 dado de cara ou coroa, 1 moeda de plástico, 1 caixa com 6 divisórias e 1 código do Pokémon TCG Live.",
  );
  assert.notEqual(contentsOf(ETB_PC), contentsOf(ETB));
  // Nem se perder a etiqueta de idioma e cair na página da Celebração.
  assert.equal(contentsOf({ ...ETB_PC, language: undefined }), undefined);
  assert.equal(contentsOf({ ...ETB_PC, language: "Português" }), undefined);
});

test("o texto vale só para o idioma conferido", () => {
  assert.equal(contentsOf({ ...ETB, language: "Português" }), undefined);
  assert.equal(contentsOf({ ...COMBO, language: "Inglês" }), undefined);
});

test("o que falta conferir não ganha texto", () => {
  // A ETB não diz cartas por pacote, e a mini lata não diz quantos pacotes nem o modelo.
  assert.doesNotMatch(contentsOf(ETB), /\d+ cartas cada/);
  assert.doesNotMatch(contentsOf(item("Mini Lata - Celebração de 30 Anos", "Português")), /pacote|modelo/i);
  assert.equal(contentsOf(item("Blister Triplo - Celebração de 30 Anos - Coleção com Adesivos - Pikachu", "Português")), undefined);
  assert.equal(contentsOf(item("Box Coleção Premium - Celebração de 30 Anos - Ditto", "Português")), undefined);
});

test("os japoneses de 30 anos têm o quadro na página do produto, sem página de coleção", () => {
  assert.equal(collectionOf(BOOSTER_JP).slug, "30-anos-japao");
  assert.equal(collectionOf(BOX_JP).slug, "30-anos-japao");
  assert.equal(collectionBySlug("pokemon", "30-anos-japao"), undefined);
  assert.deepEqual(liveCollections([BOOSTER_JP, BOX_JP]), []);
});

test("só os decks ST-33 a ST-36 trazem o pacote OP-16", () => {
  const deck = (n, resto) => contentsOf(item(`Deck Inicial - ST-${n} - ${resto}`, "Inglês", "onepiece"));
  for (const [n, resto] of [
    [33, "BLUE Kuzan"],
    [34, "PURPLE Charlotte Katakuri"],
    [35, "RED/BLACK Sabo"],
    [36, "YELLOW EustassCaptainKid"],
  ]) {
    assert.equal(
      deck(n, resto),
      "Deck pronto para jogar, com 51 cartas (1 líder e 50), 10 cartas DON!!, 1 tapete de jogo e 1 pacote OP-16. Cartas em inglês.",
    );
  }
  for (const [n, resto] of [
    [31, "RED Monkey.D.Luffy"],
    [32, "GREEN Roronoa Zoro"],
  ]) {
    assert.equal(deck(n, resto), "Deck pronto para jogar, montado em torno do líder da cor indicada no nome.");
  }
});

test("a página da Celebração mostra os outros selados de 30 anos à venda, o booster japonês primeiro", async () => {
  const { alsoInCollection } = await import("../lib/sealed-guide.ts");
  const pagina = collectionBySlug("pokemon", "celebracao-30-anos");
  const box = { ...BOX_JP, price: 119900 };
  const booster = { ...BOOSTER_JP, price: 5590 };
  const sylveon = { ...item("(CHN) Kit Colecionável - Card Display 30th Celebration - Sylveon"), price: 28990 };
  const greninja = { ...item("(CHN) Kit Colecionável - Card Display 30th Celebration - Greninja"), price: 4990 };
  const outros = [item("Booster One Piece OP18", "Inglês", "onepiece"), item("Mega Dream BB", undefined)];

  const bloco = alsoInCollection(pagina, [box, COMBO, ETB, ETB_PC, sylveon, ...outros, greninja, booster]);
  assert.equal(bloco.title, "Também dos 30 anos");
  assert.equal(bloco.text, "4 produtos, em japonês e em chinês.");
  assert.deepEqual(bloco.items, [booster, greninja, sylveon, box]);

  // O texto acompanha o estoque, e sem nada à venda o bloco some.
  assert.equal(alsoInCollection(pagina, [box, COMBO]).text, "1 produto, em japonês.");
  assert.equal(alsoInCollection(pagina, [sylveon]).text, "1 produto, em chinês.");
  assert.equal(alsoInCollection(pagina, [COMBO, ETB, ETB_PC]), undefined);
  // As outras coleções não mudam.
  assert.equal(alsoInCollection(collectionBySlug("pokemon", "reinado-delta"), [box, booster]), undefined);
});

test("aviso acima do botão só nas boxes Hiroshima e Tohoku e na Mini Lata", async () => {
  const { noticeOf } = await import("../lib/sealed-guide.ts");
  const aviso = "Não traz pacotes de booster. Vem com 1 carta, caixa, 64 sleeves e deck case.";
  assert.equal(noticeOf(item("Box Coleção - Pokémon Center Hiroshima", "Japonês")), aviso);
  assert.equal(noticeOf(item("Box Coleção - Pokémon Center Tohoku", "Japonês")), aviso);
  // Fukuoka não foi conferida, e os baralhos já dizem no nome o que são.
  assert.equal(noticeOf(item("Box Coleção - Pokémon Center Fukuoka", "Japonês")), undefined);
  const outros = ESPERADO.map(([s]) => s).filter((s) => !s.name.startsWith("Mini Lata"));
  assert.equal(outros.length, ESPERADO.length - 1);
  for (const s of [...outros, ETB_PC]) assert.equal(noticeOf(s), undefined, s.name);
});

test("Mini Lata: o aviso diz o preço de 1 lata e a foto do expositor, só em português, sem número de pacotes", async () => {
  const { noticeOf } = await import("../lib/sealed-guide.ts");
  const lata = item("Mini Lata - Celebração de 30 Anos", "Português");
  assert.equal(noticeOf(lata), "O preço é de 1 lata. A foto mostra o expositor.");
  assert.doesNotMatch(noticeOf(lata), /pacote/i);
  for (const parte of [/1 lata/, /foto mostra o expositor/]) assert.match(contentsOf(lata), parte);
  assert.equal(noticeOf({ ...lata, language: "Inglês" }), undefined);
  assert.equal(noticeOf({ ...lata, language: undefined }), undefined);
  assert.equal(noticeOf({ ...lata, game: "onepiece" }), undefined);
  // Lata de outra linha: a foto ainda não foi conferida.
  assert.equal(noticeOf(item("Mini Lata - Megaevolução 6 - Reinado Delta", "Português")), undefined);
});

// O aviso (lote 10) é o resumo do quadro "O que vem" (lote 18): mudar um pede mudar o outro.
test("boxes Hiroshima e Tohoku: o aviso e o quadro contam a mesma coisa", async () => {
  const { noticeOf, NO_BOOSTER } = await import("../lib/sealed-guide.ts");
  for (const cidade of ["Hiroshima", "Tohoku"]) {
    const box = item(`Box Coleção - Pokémon Center ${cidade}`, "Japonês");
    const [aviso, quadro] = [noticeOf(box), contentsOf(box)];
    for (const texto of [aviso, quadro]) {
      assert.ok(texto.startsWith(NO_BOOSTER), texto);
      for (const parte of [/\b1 carta\b/, /\bcaixa\b/, /\b64 sleeves\b/, /\bdeck case\b/]) assert.match(texto, parte);
    }
    assert.ok(aviso.length < quadro.length, "o aviso é o curto");
    assert.ok(quadro.includes(`Pikachu de ${cidade}`));
  }
});

test("booster 30 JP: nada promete 1 Pikachu por pacote, só o que a página oficial diz", () => {
  const t = contentsOf(BOOSTER_JP);
  assert.match(t, /1 Energia Básica garantida/);
  assert.match(t, /30 tipos de Pikachu foil/);
  assert.doesNotMatch(t, /1 é um Pikachu|Pikachu especial/i);
});
