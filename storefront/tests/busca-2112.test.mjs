import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote da busca de 21/12: G935 (vitrine do jogo), G936 (mega evolução), G937 (presente com
// produto), G938 (teto de preço por jogo), G939 (número que não existe), G864 (erros de escrita
// e apelidos) e G838 (nome da coleção em português).
const { searchCatalog } = await import("../lib/search.ts");
const { gameOf, sound, storeOf, storeRedirect, tcgAlone, withoutTcg, withAliases, onlyGameWords } = await import(
  "../lib/search-terms.ts"
);
const { gamePixel } = await import("../lib/games.ts");
const { capText, underPrice, withoutPrice } = await import("../lib/gift-search.ts");
const { gameCap } = await import("../lib/game-cap.ts");
const { GAME_NAMES } = await import("../lib/games.ts");
const { giftProducts } = await import("../lib/gift-products.ts");
const { GAME_HUBS } = await import("../lib/game-hubs.ts");
const { sortRowScroll, SORT_ROW_GAP } = await import("../lib/sort-row.ts");

const raw = JSON.parse(readFileSync(new URL("./busca-catalogo.json", import.meta.url), "utf8"));
const CATALOG = {
  singles: raw.singles.map((s) => ({ kind: "single", set: "", language: "", ...s })),
  sealed: raw.sealed.map((s) => ({ kind: "sealed", set: "", ...s })),
  accessories: raw.accessories.map((s) => ({ kind: "accessory", game: "acessorios", set: "", ...s })),
  soldOut: { singles: [], sealed: [], accessories: [] },
};
const find = (term) => searchCatalog(CATALOG, term);
const names = (r) => [...r.sealed, ...r.singles, ...r.accessories].map((p) => p.name);
const ids = (r) => [...r.sealed, ...r.singles, ...r.accessories].map((p) => p.slug).join(",");

test("G935: o jogo com tcg vai para a vitrine do jogo", () => {
  const to = (t) => storeOf(t, GAME_HUBS);
  assert.equal(to("pokemon tcg"), "/pokemon-tcg");
  assert.equal(to("TCG Pokémon"), "/pokemon-tcg");
  assert.equal(to("one piece tcg"), "/one-piece-card-game");
  assert.equal(to("pokemon card game"), "/pokemon-tcg");
  assert.equal(to("one piece card game"), "/one-piece-card-game");
  assert.equal(to("riftbound tcg"), "/riftbound");
  // O mesmo link do rodapé.
  const footer = readFileSync(new URL("../components/chrome/Footer.tsx", import.meta.url), "utf8");
  for (const h of GAME_HUBS) {
    assert.ok(footer.includes(`href="${h.path}"`), h.path);
  }
});

test("G935: tcg sozinho fica na busca, com a escolha do jogo", () => {
  for (const t of ["tcg", "TCG", "card game", "jogo de cartas", "Jogo de Cartas", "trading card game", " tcg "]) {
    assert.equal(storeOf(t, GAME_HUBS), undefined, t);
    assert.equal(tcgAlone(t), true, t);
  }
  for (const t of ["pokemon tcg", "tcg charizard", "booster tcg", "", "tcgplayer", "card", "cartas", "jogo"]) {
    assert.equal(tcgAlone(t), false, t);
  }
});

test("G935: com outra palavra, tcg é neutro e a busca usa o resto", () => {
  assert.equal(withoutTcg("tcg charizard"), "charizard");
  assert.equal(withoutTcg("Booster TCG"), "booster");
  assert.equal(withoutTcg("charizard card game"), "charizard");
  assert.equal(withoutTcg("tcg"), undefined);
  assert.equal(withoutTcg("charizard"), undefined);
  assert.equal(withoutTcg("tcgplayer"), undefined);
  for (const [t, same] of [["tcg charizard", "charizard"], ["booster tcg", "booster"], ["pikachu jogo de cartas", "pikachu"]]) {
    assert.ok(find(same).total > 0, same);
    assert.equal(ids(find(t)), ids(find(same)), t);
  }
});

test("G935: termo com produto, jogo sem vitrine ou dois jogos fica na busca", () => {
  for (const t of ["pokemon", "one piece", "carta", "cartas", "pokemon charizard", "booster pokemon tcg", "tcg sleeve",
    "lorcana tcg", "pokemon one piece tcg", "charizard tcg", "", "tcgplayer", "card"]) {
    assert.equal(storeOf(t, GAME_HUBS), undefined, t);
  }
});

test("G936: mega evolução com espaço acha o mesmo que megaevolucao", () => {
  const junto = find("megaevolucao");
  assert.ok(junto.total > 0);
  for (const t of ["mega evolução", "Mega Evolucao", "mega evolucao"]) {
    assert.equal(ids(find(t)), ids(junto), t);
  }
});

test("G864: erros de escrita viram o nome certo, com o aviso", () => {
  for (const [t, certo] of [["xarizard", "charizard"], ["esquirtle", "squirtle"], ["lufi", "luffy"]]) {
    const r = find(t);
    assert.ok(r.total > 0, t);
    assert.equal(r.corrected, certo, t);
    assert.ok(names(r).every((n) => new RegExp(certo, "i").test(n)), t);
  }
});

test("G864: o som da palavra junta ch/x, w/u, o final e letra dobrada", () => {
  assert.equal(sound("xarizard"), sound("charizard"));
  assert.equal(sound("esquirtle"), sound("squirtle"));
  assert.equal(sound("pikaxu"), sound("pikachu"));
  assert.equal(sound("mewtu"), sound("mewtwo"));
  assert.equal(sound("zorro"), sound("zoro"));
  assert.equal(sound("lufi"), sound("lufy"));
  assert.notEqual(sound("charizard"), sound("charmander"));
});

test("G864: apelidos de produto e raridade", () => {
  assert.deepEqual(names(find("bb op18")), ["Booster Box One Piece OP18 The Dominance of God"]);
  for (const t of ["triple pack", "tripack", "Triple Pack"]) {
    const r = find(t);
    assert.equal(r.total, 5, t);
    assert.ok(names(r).every((n) => /Blister Triplo/.test(n)), t);
  }
  assert.ok(names(find("baralho pronto")).every((n) => /Baralho Pré Construído|Deck Inicial/.test(n)));
  assert.ok(find("baralho pronto").total > 0);
  assert.ok(find("sir").total > 0);
  assert.ok(find("carta rara").total > 0);
  assert.ok(find("carta holografica").total > 0);
  assert.equal(withAliases("sar"), "special art rare");
  assert.equal(withAliases("carta dourada"), "carta gold");
  assert.equal(withAliases("charizard"), undefined);
});

test("G838: o nome da coleção em português acha as cartas", () => {
  assert.ok(find("rivais predestinados").total > 0);
  assert.ok(names(find("rivais predestinados")).every((n) => !/Charizard/.test(n)));
  assert.deepEqual(names(find("chamas obsidianas")), names(find("obsidiana em chamas")));
  assert.ok(find("chamas obsidianas").total > 0);
});

test("G939: número que não existe mostra o nome, com o aviso do número", () => {
  const r = find("charizard 201");
  assert.ok(r.total > 0);
  assert.deepEqual(r.missingNumber, { number: "201", shown: "charizard" });
  assert.equal(find("luffy 999").missingNumber?.shown, "luffy");
  // Número que existe não ganha aviso.
  for (const t of ["charizard", "mew 151", "199/165"]) {
    assert.equal(find(t).missingNumber, undefined, t);
  }
  // Teto de preço não vira número de carta.
  assert.equal(find("charizard ate 50").missingNumber, undefined);
});

test("G938: o teto de preço respeita o jogo", () => {
  const base = { kind: "sealed", set: "", qty: 1 };
  const sealed = [
    { ...base, slug: "a", game: "pokemon", name: "Booster A", price: 3000 },
    { ...base, slug: "b", game: "onepiece", name: "Booster B", price: 4000 },
    { ...base, slug: "c", game: "onepiece", name: "Booster C", price: 9000 },
  ];
  assert.equal(gameOf("one piece ate 50"), "onepiece");
  assert.equal(gameOf("pokemon ou one piece"), undefined);
  assert.deepEqual(underPrice(sealed, 50, gameOf("one piece ate 50")).map((s) => s.slug), ["b"]);
  assert.deepEqual(underPrice(sealed, 50, gameOf("ate 50")).map((s) => s.slug).sort(), ["a", "b"]);
});

test("G937: presente com nome é a busca do nome, com o título para presente", () => {
  const charizard = giftProducts(CATALOG, "presente charizard");
  assert.equal(charizard?.term, "charizard");
  assert.equal(charizard.title, "Charizard para presente");
  assert.equal(charizard.pokemon, true);
  // A grade é igual à da busca do nome: a mesma ordem e os mesmos cards.
  assert.equal(ids(charizard.result), ids(find("charizard")));
  assert.equal(giftProducts(CATALOG, "Presentes para Charizard")?.title, "Charizard para presente");
  assert.equal(giftProducts(CATALOG, "presente pra pikachu")?.title, "Pikachu para presente");
  const luffy = giftProducts(CATALOG, "presente de natal para o luffy");
  assert.equal(luffy?.title, "Luffy para presente");
  // O guia é de Pokémon: só aparece com pelo menos 1 produto Pokémon.
  assert.equal(luffy.pokemon, false);
  const xarizard = giftProducts(CATALOG, "presente xarizard");
  assert.equal(xarizard?.title, "Charizard para presente");
  assert.equal(xarizard.result.corrected, undefined);
  for (const t of ["presente charizard", "presente xarizard", "presente de natal para o luffy"]) {
    assert.doesNotMatch(giftProducts(CATALOG, t).title, /natal/i, t);
  }
  // Só a ocasião, o jogo ou o preço continuam no guia.
  for (const t of ["presente", "natal", "kit de natal", "presente pokemon", "presente pokemon tcg", "presente ate 100", "presente xyzw"]) {
    assert.equal(giftProducts(CATALOG, t), undefined, t);
  }
  assert.equal(giftProducts(CATALOG, "charizard"), undefined);
  assert.equal(onlyGameWords("pokemon tcg"), true);
  assert.equal(onlyGameWords("pokemon charizard"), false);
});

test("sem falso positivo: o que já achava continua igual", () => {
  for (const t of ["charizard", "pikachu", "squirtle", "luffy", "zoro", "mew", "booster", "etb", "sleeve",
    "151", "199/165", "op18", "megaevolucao", "obsidiana", "rivais", "carta", "mega"]) {
    const r = find(t);
    assert.equal(r.missingNumber, undefined, t);
    if (r.total > 0) {
      assert.equal(r.corrected, undefined, t);
    }
  }
  // Palavra comum que não tem no estoque não vira produto.
  for (const t of ["mesa", "cadeira", "sapato", "geladeira", "celular", "bola"]) {
    assert.equal(find(t).total, 0, t);
  }
});

test("G943: o 307 para a vitrine leva junto o nao-medir da busca", () => {
  assert.equal(storeRedirect("/pokemon-tcg", "1"), "/pokemon-tcg?nao-medir=1");
  assert.equal(storeRedirect("/one-piece-card-game", ["1", "0"]), "/one-piece-card-game?nao-medir=1");
  assert.equal(storeRedirect("/pokemon-tcg", "0"), "/pokemon-tcg?nao-medir=0");
  assert.equal(storeRedirect("/pokemon-tcg", undefined), "/pokemon-tcg");
  // A página usa o helper no redirect, com o parâmetro da URL.
  const page = readFileSync(new URL("../app/buscar/page.tsx", import.meta.url), "utf8");
  assert.match(page, /redirect\(storeRedirect\(store, params\[OPT_OUT_PARAM\]\)\)/);
});

test("G935: a tela Escolha o jogo e a linha do guia, no código da página", () => {
  const page = readFileSync(new URL("../app/buscar/page.tsx", import.meta.url), "utf8");
  const picker = readFileSync(new URL("../components/search/GamePicker.tsx", import.meta.url), "utf8");
  // "tcg" sozinho abre a escolha do jogo, antes da busca.
  assert.match(page, /if \(tcgAlone\(term\)\) \{\s*return \(\s*<Container[^>]*>\s*<SearchedTerm term=\{term\} \/>\s*<GamePicker \/>/);
  // Os 3 jogos, sem cortar nenhum, com o nome do menu (Designer 21/12).
  assert.match(picker, /\{GAME_HUBS\.map\(\(h\) => \(/);
  assert.doesNotMatch(picker, /GAME_HUBS\.(slice|filter)/);
  assert.deepEqual(GAME_HUBS.map((h) => h.game), ["pokemon", "onepiece", "riftbound"]);
  assert.match(picker, /<span className="whitespace-nowrap">\{gamePixel\(h\.game, h\.name\)\}<\/span>/);
  assert.deepEqual(GAME_HUBS.map((h) => gamePixel(h.game, h.name)), ["POKEMON", "ONE PIECE", "RIFTBOUND"]);
  // A linha do guia de presentes só com produto Pokémon.
  assert.equal((page.match(/<GiftGuideNote \/>/g) ?? []).length, 1);
  assert.match(page, /note=\{gift\.pokemon \? <GiftGuideNote \/> : undefined\}/);
});

test("G937: quem é o presente não vira produto (igual à main)", () => {
  for (const quem of ["filho", "filha", "namorado", "namorada", "crianca", "menino", "menina", "amigo", "amiga"]) {
    const t = `presente para ${quem} pikachu`;
    assert.equal(giftProducts(CATALOG, t), undefined, t);
    assert.equal(find(t).total, 0, t);
  }
});

test("carta rara: sinônimo acha sem a linha de correção; erro de escrita tem a linha", () => {
  for (const t of ["carta rara", "rara", "sir", "holografica"]) {
    const r = find(t);
    assert.ok(r.total > 0, t);
    assert.equal(r.corrected, undefined, t);
  }
  assert.equal(find("carta rara").total, find("rara").total);
  assert.equal(find("xarizard").corrected, "charizard");
  assert.equal(find("pikaxu").corrected, "pikachu");
});

// #435, "{jogo} ate N", regra final (Designer e Lead 22/12, review/design.md): o teto vale para
// selado, carta avulsa e acessório do jogo. Catálogo pequeno, com preço no limite e preço igual.
const cp = (kind, slug, game, name, reais) =>
  ({ kind, slug, game, name, set: "", language: "", number: "", qty: 2, price: Math.round(reais * 100) });
const CAP = {
  singles: [
    cp("single", "rb-s1", "riftbound", "Sacred Protector", 0.5),
    cp("single", "rb-s2", "riftbound", "Jinx Rebel", 100),
    cp("single", "rb-s3", "riftbound", "Ahri Nine", 100.01),
    cp("single", "pk-rb", "pokemon", "Pikachu Riftbound", 9),
    cp("single", "pk-s1", "pokemon", "Pikachu", 8),
    cp("single", "op-s1", "onepiece", "Luffy", 1),
  ],
  sealed: [
    cp("sealed", "rb-box", "riftbound", "Booster Box Origins", 669.99),
    cp("sealed", "rb-bst", "riftbound", "Booster Origins", 30),
    cp("sealed", "rb-bst2", "riftbound", "Booster Origins Promo", 30),
    cp("sealed", "pk-etb", "pokemon", "ETB Pokemon", 400),
    cp("sealed", "pk-bst", "pokemon", "Booster Pokemon", 30),
  ],
  accessories: [
    cp("accessory", "ac-rb", "acessorios", "Sleeve Riftbound", 30),
    cp("accessory", "ac-pk", "acessorios", "Sleeve Pokemon", 45),
    cp("accessory", "ac-x", "acessorios", "Fichario", 5),
  ],
  soldOut: { singles: [], sealed: [], accessories: [] },
};
const all = (r) => [...r.sealed, ...r.singles, ...r.accessories];
const slugs = (r) => all(r).map((p) => p.slug);
const prices = (list) => list.map((p) => p.price);
const desc = (list) => list.every((p, i) => i === 0 || list[i - 1].price >= p.price);
const asc = (list) => list.every((p, i) => i === 0 || list[i - 1].price <= p.price);
const PAGE = () => readFileSync(new URL("../app/buscar/page.tsx", import.meta.url), "utf8");

test("#435 teto do jogo, cabe algo: só o que cabe, do mais caro, título Em estoque até R$ N, sem aviso", () => {
  const g = gameCap(CAP, "riftbound ate 100");
  assert.equal(g.fits, true);
  assert.equal(g.game, "riftbound");
  // O teto vale para selado, carta avulsa e acessório; R$ 100 cabe em "até 100", R$ 100,01 não.
  assert.deepEqual(g.result.sealed.map((p) => p.slug), ["rb-bst", "rb-bst2"]);
  assert.deepEqual(g.result.singles.map((p) => p.slug), ["rb-s2", "rb-s1"]);
  assert.deepEqual(g.result.accessories.map((p) => p.slug), ["ac-rb"]);
  assert.equal(g.result.total, 5);
  // Igual à busca do jogo sem o teto, filtrada até o preço.
  const plain = all(searchCatalog(CAP, "riftbound")).filter((p) => p.game === "riftbound" || p.game === "acessorios");
  assert.deepEqual(slugs(g.result).sort(), plain.filter((p) => p.price <= 10000).map((p) => p.slug).sort());
  // Produto de outro jogo nunca entra, nem com o nome do jogo.
  assert.ok(all(g.result).every((p) => p.game !== "pokemon" && p.game !== "onepiece"));
  assert.equal(all(g.result).some((p) => p.slug === "pk-rb"), false);
  // No limite: o produto que custa o teto exato cabe.
  assert.deepEqual(slugs(gameCap(CAP, "pokemon ate 8").result), ["pk-s1"]);
  assert.equal(gameCap(CAP, "pokemon ate 7,99").fits, false);
  assert.equal(GAME_NAMES.riftbound, "Riftbound");
  const page = PAGE();
  assert.match(page, /title=\{capped\.fits \? `Em estoque até \$\{capText\(capped\.cap\)\}` : undefined\}/);
  assert.match(page, /note=\{\s*capped\.fits \? undefined : \(\s*<SearchNotice>/);
  assert.equal(capText(100), "R$\u00a0100");
  assert.equal(capText(99.9), "R$\u00a099,90");
  assert.equal(capText(1500), "R$\u00a01.500");
});

test("#435 teto do jogo, nada cabe: tudo do jogo do menor preço, com o aviso e o nome com acento", () => {
  const g = gameCap(CAP, "pokemon ate 5");
  assert.equal(g.fits, false);
  assert.equal(g.game, "pokemon");
  // Tudo do jogo que a busca acha, de selado a acessório, sem teto.
  assert.deepEqual(g.result.sealed.map((p) => p.slug), ["pk-bst", "pk-etb"]);
  assert.deepEqual(g.result.singles.map((p) => p.slug), ["pk-s1", "pk-rb"]);
  assert.deepEqual(g.result.accessories.map((p) => p.slug), ["ac-pk"]);
  assert.deepEqual(g.result.order, ["single", "sealed", "accessory"]);
  assert.ok(all(g.result).every((p) => p.game === "pokemon" || p.game === "acessorios"));
  assert.equal(gameCap(CAP, "one piece ate 0,5").fits, false);
  assert.deepEqual(slugs(gameCap(CAP, "one piece ate 0,5").result), ["op-s1"]);
  // O aviso: "Não achamos Pokémon até R$ 5. Mostrando Pokémon em estoque, do menor preço."
  assert.equal(GAME_NAMES.pokemon, "Pokémon");
  assert.equal(GAME_NAMES.onepiece, "One Piece");
  const page = PAGE();
  assert.match(page, /const name = GAME_NAMES\[capped\.game\] \?\? capped\.game;/);
  assert.match(page, /<SearchNotice>\s*Não achamos \{name\} até \{capText\(capped\.cap\)\}\. Mostrando \{name\} em estoque, do menor preço\.\s*<\/SearchNotice>/);
  assert.equal((page.match(/<SearchNotice>/g) ?? []).length, 1);
});

test("#435 teto do jogo, jogo sem estoque: fica o Não achamos de hoje", () => {
  const noRift = {
    ...CAP,
    singles: CAP.singles.filter((p) => p.game !== "riftbound"),
    sealed: CAP.sealed.filter((p) => p.game !== "riftbound"),
  };
  // Só o sleeve sem jogo acharia "riftbound": não conta como estoque do jogo.
  assert.equal(gameCap(noRift, "riftbound ate 100"), undefined);
  assert.equal(gameCap(noRift, "riftbound ate 1"), undefined);
  // Sem jogo, sem preço ou só o preço: não é o teto do jogo.
  assert.equal(gameCap(CAP, "ate 100"), undefined);
  assert.equal(gameCap(CAP, "riftbound"), undefined);
  assert.equal(gameCap(CAP, "pokemon ou riftbound ate 100"), undefined);
  // A página só usa o teto do jogo sem esgotado e sem número de carta.
  assert.match(PAGE(), /const capped = result\.soldOut\.length === 0 && !result\.byNumber \? gameCap\(catalog, term\) : undefined;/);
  // O resto do termo, sem a frase de preço.
  assert.equal(withoutPrice("riftbound ate 100"), "riftbound");
  assert.equal(withoutPrice("Pokémon até R$ 50"), "pokemon");
  assert.equal(withoutPrice("one piece 50 reais"), "one piece");
  assert.equal(withoutPrice("ate 100"), "");
});

test("#435 teto do jogo: a ordem não troca entre os casos e o preço igual fica estável", () => {
  const fits = gameCap(CAP, "riftbound ate 100");
  const none = gameCap(CAP, "pokemon ate 5");
  // Cabe algo: do mais caro para o mais barato. Nada cabe: do menor para o maior.
  for (const list of [fits.result.sealed, fits.result.singles]) {
    assert.ok(desc(list), prices(list).join(","));
  }
  for (const list of [none.result.sealed, none.result.singles]) {
    assert.ok(asc(list), prices(list).join(","));
  }
  assert.deepEqual(fits.result.order, ["single", "sealed", "accessory"]);
  assert.equal(fits.result.order[0], "single");
  assert.equal(all(fits.result).length > 0 && fits.result.singles[0].price, 10000);
  // Preço igual: a ordem da busca, a mesma em toda rodada.
  for (let i = 0; i < 3; i++) {
    assert.deepEqual(gameCap(CAP, "riftbound ate 100").result.sealed.map((p) => p.slug), ["rb-bst", "rb-bst2"]);
  }
  // A página abre na mesma ordem: mais caro quando cabe, menor preço no aviso.
  const page = PAGE();
  assert.match(page, /const sort = capped\.fits \? "maior-preco" : "menor-preco";/);
  assert.match(page, /ordem=\{cleanTerm\(params\.ordem\) \|\| sort\}\s*startSort=\{sort\}/);
  // Nas cartas, o botão aceso é o da ordem da tela, não "Mais relevantes".
  const results = readFileSync(new URL("../components/search/Results.tsx", import.meta.url), "utf8");
  const browse = readFileSync(new URL("../components/singles/SinglesBrowse.tsx", import.meta.url), "utf8");
  assert.match(results, /filtersOnTop\s*startSort=\{startSort\}/);
  assert.match(browse, /const defaultSort = startSort \?\? \(initialSet \? NUMBER_SORT : "relevancia"\);/);
});

// #435 O1 (Designer 22/12): a fila de ordem das cartas abre rolada até o botão aceso.
// Fila de ponta a ponta da tela (-mx-5), como no celular; posições de botão medidas no lab.
const visivel = (row, b, novo) => {
  const d = (novo ?? row.scrollLeft) - row.scrollLeft;
  return { left: b.left - d, right: b.right - d };
};
test("#435 O1: o botão aceso fora da tela faz a fila rolar até ele, a 320 e a 390", () => {
  for (const W of [320, 390]) {
    const row = { left: 0, right: W, scrollLeft: 0 };
    // FILTROS, Mais relevantes, Menor preço, Maior preço: o aceso é o último, fora da tela.
    for (const lit of [{ left: 446, right: 560 }, { left: 300, right: 420 }, { left: W - 20, right: W + 90 }]) {
      const novo = sortRowScroll(row, lit);
      assert.equal(novo, lit.left - SORT_ROW_GAP, `${W} ${lit.left}`);
      const depois = visivel(row, lit, novo);
      assert.ok(depois.left >= 0 && depois.right <= W, `${W}: ${JSON.stringify(depois)}`);
      assert.equal(depois.left, SORT_ROW_GAP);
      // Rolada, a fila não rola de novo.
      assert.equal(sortRowScroll({ ...row, scrollLeft: novo }, depois), undefined);
    }
  }
});

test("#435 O1: com o aceso já inteiro na tela, nada muda; à esquerda, volta sem passar do 0", () => {
  // "Mais relevantes" fora da busca: já visível.
  assert.equal(sortRowScroll({ left: 0, right: 320, scrollLeft: 0 }, { left: 128, right: 262 }), undefined);
  assert.equal(sortRowScroll({ left: 0, right: 390, scrollLeft: 0 }, { left: 0, right: 390 }), undefined);
  // Fila já rolada e aceso escondido à esquerda.
  assert.equal(sortRowScroll({ left: 0, right: 320, scrollLeft: 300 }, { left: -150, right: -30 }), 134);
  assert.equal(sortRowScroll({ left: 0, right: 320, scrollLeft: 10 }, { left: -2, right: 100 }), 0);
});

test("#435 O18: com a fila deslocada da borda (x > 0), a conta usa a borda da fila", () => {
  // Fila dentro de um recuo: começa em x = 24 (e em x = 40) e não na borda da tela.
  for (const [x, W] of [[24, 320], [40, 390]]) {
    const row = { left: x, right: x + W - 2 * x, scrollLeft: 0 };
    const lit = { left: 470, right: 584 };
    const novo = sortRowScroll(row, lit);
    assert.equal(novo, 470 - x - SORT_ROW_GAP, `x=${x}`);
    const depois = visivel(row, lit, novo);
    // O aceso fica a 16 px da borda da fila, não da borda da tela.
    assert.equal(depois.left, x + SORT_ROW_GAP, `x=${x}`);
    assert.ok(depois.left >= row.left && depois.right <= row.right, `x=${x}: ${JSON.stringify(depois)}`);
    assert.equal(sortRowScroll({ ...row, scrollLeft: novo }, depois), undefined);
  }
  // Fila já rolada e deslocada: o aceso escondido à esquerda da fila (mas dentro da tela) volta.
  assert.equal(sortRowScroll({ left: 24, right: 296, scrollLeft: 200 }, { left: 10, right: 120 }), 170);
  // Inteiro dentro da fila deslocada: nada muda.
  assert.equal(sortRowScroll({ left: 24, right: 296, scrollLeft: 0 }, { left: 40, right: 150 }), undefined);
  // Cortado só pela borda direita da fila (ainda dentro da tela): rola.
  assert.equal(sortRowScroll({ left: 24, right: 296, scrollLeft: 0 }, { left: 200, right: 310 }), 160);
});

test("#435 O1: a SinglesBrowse rola só a fila, na horizontal e sem animação", () => {
  const browse = readFileSync(new URL("../components/singles/SinglesBrowse.tsx", import.meta.url), "utf8");
  const efeito = browse.match(/const sortRowStart = useRef<HTMLButtonElement>\(null\);\s*useLayoutEffect\(\(\) => \{([\s\S]*?)\}, \[sort\]\);/);
  assert.ok(efeito, "efeito da fila de ordem");
  const corpo = efeito[1];
  assert.match(corpo, /const row = sortRowStart\.current\?\.parentElement;/);
  assert.match(corpo, /querySelector<HTMLElement>\('\[aria-pressed="true"\]'\)/);
  assert.match(corpo, /sortRowScroll\(\{ left: r\.left, right: r\.right, scrollLeft: row\.scrollLeft \}, lit\.getBoundingClientRect\(\)\)/);
  assert.match(corpo, /if \(left !== undefined\) row\.scrollTo\(\{ left, behavior: "instant" \}\);/);
  // Nada que role a página na vertical.
  assert.doesNotMatch(corpo, /scrollIntoView|window\.|document\.|top:|scrollTop|scrollBy|smooth/);
  // A âncora é o FILTROS, 1º filho da fila de ordem; a fila e os botões não mudam.
  assert.match(browse, /<ScrollRow label="Filtrar e ordenar">\s*\{\/\*[^*]*\*\/\}\s*<button\s+ref=\{sortRowStart\}/);
  assert.match(browse, /\{SINGLE_SORTS\.map\(\(s\) => \(\s*<FilterChip/);
});
