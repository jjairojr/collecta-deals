import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

const { collectionOf, contentsOf } = await import("../lib/sealed-guide.ts");

// Nome e idioma como o catálogo entrega: a etiqueta da Liga já virou idioma, menos a
// "(CHN)", que fica no nome.
const item = (name, language, game = "pokemon") => ({ game, kind: "sealed", name, language, price: 1000 });
const onePiece = (name, language) => item(name, language, "onepiece");

const DARKRAI = item("Box Coleção Mega Forças - Mega Darkrai", "Português");
const ZERAORA = item("Box Coleção Mega Forças - Mega Zeraora", "Português");
const TORNEIOS = item("Box Coleção de Torneios - Mega Rayquaza ex", "Português");
const GRENINJA = item("Baralho Pré Construído - Baralho Batalha de Liga - Mega Greninja ex", "Português");
const PARCEIRO = item("Box Coleção Ilustração Parceiro Inicial - Serie 3", "Português");
const UNITARIO = item("Blister Unitário - Megaevolução 6 - Reinado Delta", "Português");
const MEGA_DREAM = item("Mega Dream BB");
const STORM = item("Storm Emeralda Booster Box", "Japonês");
const GEM_4 = item("(CHN) Caixa de Booster - GEM Pack Vol.4");
const GEM_BADGE = item("(CHN) Gem Badge Vol. 2");
const PRISMATIC = item("Coleção Treinador Avançado - Escarlate e Violeta 8.5 - Evoluções Prismáticas", "Inglês");
const DP_13 = onePiece("ONE PIECE OP 18 THE DOMINANCE OF GOD DOUBLE PACK (DP-13)", "Inglês");
const DP_12 = onePiece("Caixa Colecionável - Double Pack Set Vol.12 - DP-12 - The World's Strongest Warriors", "Inglês");
const HEROINES = onePiece("Gift Collection- One Piece HEROINES");
const OP18 = onePiece("Booster One Piece OP18 The Dominance of God", "Inglês");
const OP18_BOX = onePiece("Booster Box One Piece OP18 The Dominance of God", "Inglês");
const BASE_SHOP = onePiece("Kit Colecionável - Base Shop Limited Card Collection Vol.1", "Japonês");
const PLAYMAT_2 = onePiece("Playmat Base Shop Limited Vol. 2 - Five Elders + The Empty Throne Card");
const PLAYMAT_5 = onePiece("Playmat Oficial Edição Limitada Vol.5 Luffy");
const STRONG = onePiece("Strong Pack Saikyo Jump");
const MEAT = onePiece("Meat Luffy Shonen Jump Promo 29º Aniversário", "Japonês");
const RADIANCE = item("Booster Box Radiance", undefined, "riftbound");

// Fonte de cada linha: conteudo-selados.md, parte 4, só o que está "Confirmado".
const ESPERADO = [
  [DARKRAI, "8 pacotes de booster com 6 cartas cada, 1 carta promocional foil do Mega Darkrai ex e 1 carta-código. São 49 cartas no total."],
  [ZERAORA, "8 pacotes de booster com 6 cartas cada, 1 carta promocional foil do Mega Zeraora ex e 1 carta-código. São 49 cartas no total."],
  [TORNEIOS, "10 pacotes de booster com 6 cartas cada e 6 cartas promocionais. São 66 cartas no total."],
  [PARCEIRO, "21 cartas no total, 3 delas promocionais."],
  [GRENINJA, "Baralho pronto de 60 cartas, caixa de baralho e contadores de dano. Não traz pacotes de booster."],
  [UNITARIO, "1 pacote de booster com 6 cartas, sem carta promocional."],
  [MEGA_DREAM, "10 pacotes com 10 cartas cada, 100 no total. Em japonês."],
  [STORM, "30 pacotes com 5 cartas cada, 150 no total. Em japonês."],
  [GEM_4, "Caixa lacrada com 18 pacotes de 4 cartas, todas foil (72 cartas), em chinês simplificado."],
  [GEM_BADGE, "3 pacotes de 4 cartas, um de cada GEM Pack (Vol.4, Vol.5 e Vol.6), e 1 broche sortido, entre 52 modelos. Cartas em chinês simplificado."],
  // G1321: a lista oficial do pokemon.com, lida em 26/12/2026.
  [PRISMATIC, "9 pacotes de booster Scarlet & Violet—Prismatic Evolutions, 1 carta promo full-art foil do Eevee, 65 sleeves (protetores) com Eevee como Pokémon Tera Estelar, 45 cartas de Energia, 1 guia do jogador, 6 dados de contador de dano, 1 dado de cara ou coroa, 2 marcadores de condição de plástico, 1 caixa com 4 divisórias e 1 código do Pokémon TCG Live."],
  [DP_13, "1 Double Pack: 2 pacotes OP-18 com 12 cartas cada e 1 carta DON!!, de 2 modelos. Cartas em inglês."],
  [DP_12, "1 Double Pack: 2 pacotes OP-17 e 1 carta DON!!, de 2 modelos. Cartas em inglês."],
  [HEROINES, "2 pacotes EB-05, 70 sleeves especiais e 10 cartas promocionais, uma de cada modelo."],
  [OP18, "1 pacote com 12 cartas. Em inglês."],
  // G1221: texto próprio da box, com a caixa display fechada.
  [OP18_BOX, "24 pacotes com 12 cartas cada, 288 no total. Em inglês. Os pacotes vêm dentro da caixa display fechada, com o lacre original de fábrica."],
  [BASE_SHOP, "6 cartas: Luffy ST21-001, Enel OP05-098, Perona OP08-021, Chopper OP08-001, Sugar OP10-003 e Usopp OP10-042. Não traz pacotes de booster."],
  [PLAYMAT_2, '1 playmat e 1 carta de Estágio "The Empty Throne".'],
  [PLAYMAT_5, "1 playmat e 1 carta do Luffy."],
  [STRONG, "1 pacote com 3 cartas, em japonês. São 3 modelos de carta ao todo."],
  [MEAT, "1 carta Monkey D. Luffy P-159, em japonês. Foi brinde da revista Weekly Shonen Jump nº 33, de 13/07/2026."],
  // G1173: texto conferido no site oficial da Riot (vagas do pacote), agora na coleção Radiance.
  [RADIANCE, "24 pacotes de booster com 14 cartas cada: 7 comuns, 3 incomuns, 1 foil de qualquer raridade, 1 rara ou épica, 1 rara ou melhor e 1 ficha ou runa."],
];

test("os 22 selados confirmados do estoque dizem o que vem, cada um com o seu texto", () => {
  for (const [s, texto] of ESPERADO) {
    assert.equal(contentsOf(s), texto, s.name);
  }
});

test("o texto vale só para o idioma conferido", () => {
  const idiomas = ["Português", "Inglês", "Japonês"];
  for (const [s] of ESPERADO) {
    if (s === GEM_4 || s === GEM_BADGE) continue; // o "(CHN)" está no nome
    const outros = idiomas.filter((i) => contentsOf({ ...s, language: i }) === contentsOf(s));
    assert.equal(outros.length, 1, `${s.name}: ${outros}`);
    if (s.language) {
      assert.deepEqual(outros, [s.language], s.name);
      assert.notEqual(contentsOf({ ...s, language: undefined }), contentsOf(s), s.name);
    }
  }
});

test("o que a loja ainda vai conferir fica sem texto novo", () => {
  const espera = [
    item("Box Coleção Ilustração Parceiro Inicial - Serie 2", "Português"),
    item("Parceiros Iniciais 30 Anos Kanto: Bulbasaur, Charmander, Squirtle (3 cartas)", "Japonês"),
    item("Desafio Estratégico - Megaevolução 6 - Reinado Delta (Kit Pré-Lançamento)", "Português"),
    item("(CHN) Caixa de Booster - CSV9.5 Terastal Gathering"),
    item("(CHN) Caixa de Booster Slim - Collect 151 Gathering"),
    item("Elite Trainer Box Pitch Black", "Inglês"),
    // G1321: as ETB Pokémon Center de Heróis Excelsos e Fogo Fantasmagórico ganharam a lista
    // oficial (tests/g1317-g1318-nome-e-title.test.mjs). A da Prismáticas segue sem texto.
    item("Coleção Treinador Avançado - Escarlate e Violeta 8.5 - Evoluções Prismáticas - Pokémon Center", "Inglês"),
    onePiece("Case OP18"),
    onePiece("Case OP18", "Inglês"),
    onePiece("Booster Box One Piece OP18 The Dominance of God"),
    onePiece("Booster One Piece OP18 The Dominance of God"),
    onePiece("Carta Promo Luffy One Piece Day 24"),
    onePiece("Watermelon Luffy Natsucomi Summer Comic 2026 Promo Eiichiro Oda"),
    item("Case Radiance", undefined, "riftbound"),
  ];
  for (const s of espera) assert.equal(contentsOf(s), undefined, s.name);
  // O GEM Pack Vol.7 tem só as cartas por pacote confirmadas: continua sem a quantidade.
  assert.equal(
    contentsOf(item("(CHN) Caixa de Booster - GEM Pack Vol.7")),
    "Caixa lacrada com pacotes de 4 cartas, todas foil, em chinês simplificado.",
  );
});

test("o que falta na fonte não aparece no texto", () => {
  // Cartas por pacote sem fonte.
  for (const s of [DP_12, HEROINES, PRISMATIC]) assert.doesNotMatch(contentsOf(s), /cartas cada|de \d+ cartas/, s.name);
  assert.doesNotMatch(contentsOf(GRENINJA), /guia|c[oó]digo/i);
  // G1321: a Prismáticas agora tem a lista oficial; o que ela não diz continua fora.
  assert.doesNotMatch(contentsOf(PRISMATIC), /cartas cada|ilustra[cç][aã]o nova|exclusiv/i);
  assert.doesNotMatch(contentsOf(PARCEIRO), /pacote|booster|adesivo/i);
  // O endereço do DP-13 diz "case", e o preço é de 1 unidade.
  assert.match(contentsOf(DP_13), /^1 Double Pack:/);
  assert.doesNotMatch(contentsOf(DP_13), /case|caixa/i);
});

test("produto sem coleção no guia não ganha coleção nem página nova", () => {
  // G1173: a Radiance ganhou coleção; o teste dela fica em g1173-guia-radiance.test.mjs.
  for (const s of [TORNEIOS, GRENINJA, MEGA_DREAM, STORM, GEM_BADGE, PRISMATIC, HEROINES]) {
    assert.equal(collectionOf(s), undefined, s.name);
  }
  // G1018 R5: o DP-13 entra no OP18, que só tem o "Sobre", sem página própria.
  assert.equal(collectionOf(DP_13)?.slug, "op18");
  assert.equal(collectionOf(DP_13)?.aboutOnly, true);
});

test("a pergunta da Box de Coleção não dá a entender que toda box traz booster", async () => {
  const { SEALED_SHELVES } = await import("../lib/sealed-guide.ts");
  const { faq } = SEALED_SHELVES.find((s) => s.slug === "box-de-colecao");
  const { a } = faq.find((f) => /O que vem/.test(f.q));
  assert.equal(a, "Varia de uma box para outra, e nem toda box traz pacotes de booster. O conteúdo de cada uma está na página do produto.");
});
