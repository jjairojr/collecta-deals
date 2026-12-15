import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 240 (G743, G229, G228): nas páginas de jogo e em /cartinhas-pokemon, no celular, o preço
// do 1º produto cabe na 1ª tela. A mudança de lugar é só abaixo de 640 px.
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const JOGO = "components/hub/GameHubPage.tsx";
const CARTINHAS = "app/cartinhas-pokemon/page.tsx";

test("240.1: o texto vai para depois dos produtos só na tela; no HTML a ordem é a de antes", () => {
  for (const [f, partes] of [
    [JOGO, ["<SectionHead title={hub.name}", "<CategoryIntro>", "<ShippingFacts", "SELADOS {pixelText", "CARTAS AVULSAS", "<SealedGrid", "<SealedShelfLinks"]],
    [CARTINHAS, ['<SectionHead title="Cartinhas', "<CategoryIntro>", 'title="Por onde começar"', 'title="Como saber se', "<SealedGrid", "<SealedCollectionLinks"]],
  ]) {
    const pagina = le(f);
    const tela = pagina.slice(pagina.indexOf("<Container"));
    assert.match(tela, /^<Container className="py-9 max-sm:pt-4">/, f);
    const ordem = partes.map((t) => tela.indexOf(t));
    assert.ok(ordem.every((p, i) => p >= 0 && (i === 0 || p > ordem[i - 1])), `${f}: ${ordem.join()}`);
    assert.equal(tela.split("max-sm:order-last").length, 2, f);
    assert.match(tela, /<div className="max-sm:flex max-sm:flex-col">\s*<div className="max-sm:order-last">\s*<CategoryIntro>/, f);
    assert.match(tela, /<SealedGrid [^\n]* first=\{FIRST_CARDS\} row \/>/, f);
    // VER TODOS: ao lado do título a partir de 640 px, depois dos cards no celular.
    assert.match(tela, /row \/>\s*<SectionLink \{\.\.\.(all|ALL)\} className="mt-3 sm:hidden" \/>/, f);
    assert.match(pagina, /label: "VER TODOS ›"/, f);
  }
  assert.match(le(JOGO), /href: `\/selado\/\$\{hub\.game\}`/);
  assert.match(le(CARTINHAS), /href: "\/selado\/pokemon"/);
});

test("240.1: no celular os botões do jogo ficam numa linha que rola, com 44 px de toque", () => {
  const pagina = le(JOGO);
  const botao = pagina.match(/const chip = "([^"]+)"/)[1];
  for (const classe of ["max-sm:min-h-11", "max-sm:shrink-0", "max-sm:whitespace-nowrap"]) {
    assert.ok(botao.includes(classe), classe);
  }
  assert.match(pagina, /mt-5 flex flex-wrap gap-3 max-sm:-mx-5 [^"]*max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:px-5/);
});

test("240.1: o título curto só muda o celular", () => {
  const cabeca = le("components/ui/SectionHead.tsx");
  assert.match(cabeca, /xs: "text-\[22px\] sm:text-\[38px\]"/);
  assert.match(cabeca, /md: "text-3xl sm:text-\[38px\]"/);
  assert.match(cabeca, /size === "xs" \? "max-sm:hidden" : ""/);
});

const { loadCatalog } = await import("../lib/catalog.ts");
const { languageOf } = await import("../lib/sealed-guide.ts");

async function selados(linhas) {
  process.env.STOREFRONT_API = "http://loja";
  globalThis.fetch = async () =>
    Response.json({
      items: linhas.map(([game, name, askBRL, extra], i) => ({
        sku: `s${i}`, kind: "sealed", game, gameLabel: game === "pokemon" ? "Pokémon" : "One Piece", name, set: "SEALED", qty: 5, askBRL, ...extra,
      })),
    });
  return (await loadCatalog()).sealed;
}

test("240.2: o card diz o idioma que está só no nome; carrinho, feed e medição ficam como estavam", async () => {
  const lista = await selados([
    ["pokemon", "Booster coleção de 30 Anos Japonês", 55.9],
    ["pokemon", "Mega Dream BB", 689.9],
    ["pokemon", "(CHN) Kit Colecionável - Card Display 30th Celebration - Sylveon", 289.9],
    ["pokemon", "(JAP) Box Coleção - Pokémon Center Tohoku", 997.99],
    ["pokemon", "(PT-BR) Blister Unitário - Reinado Delta", 14.9],
    ["onepiece", "Strong Pack Saikyo Jump", 240],
  ]);
  const doNome = lista.map((s) => s.nameLanguage);
  assert.deepEqual(doNome, ["Japonês", "Japonês", "Chinês", undefined, undefined, undefined]);
  assert.deepEqual(lista.map((s) => s.meta), ["Pokémon", "Pokémon", "Pokémon", "Pokémon · Japonês", "Pokémon · Português", "One Piece"]);
  assert.deepEqual(lista.map((s) => s.language), [undefined, undefined, undefined, "Japonês", "Português", undefined]);
  // O card e a tabela da página dizem sempre a mesma coisa, e nunca o idioma duas vezes.
  for (const s of lista) {
    assert.equal(s.language ?? s.nameLanguage, languageOf(s), s.name);
  }
  assert.match(le("components/SealedCard.tsx"), /item\.meta, item\.nameLanguage\]\s*\.filter\(Boolean\)\s*\.join\(" · "\)/);
  for (const f of ["lib/cart-lines.ts", "lib/feed.ts", "lib/analytics.ts", "lib/whatsapp.ts", "lib/seo.ts"]) {
    assert.doesNotMatch(le(f), /nameLanguage/, f);
  }
});

const { onePerType } = await import("../lib/one-per-type.ts");
const { GAME_HUBS } = await import("../lib/game-hubs.ts");
const nomes = (lista) => lista.map((s) => s.name);

test("240.3: um de cada tipo, o mais barato, do menor para o maior preço, e os 8 completos", async () => {
  const lista = await selados([
    ["pokemon", "(CHN) Kit Colecionável - Sylveon", 289.9, { featured: true }],
    ["pokemon", "(PT-BR) Blister Triplo - Spritzee", 38.9],
    ["pokemon", "(PT-BR) Blister Unitário - Reinado Delta", 14.9],
    ["pokemon", "Elite Trainer Box Pitch Black (ING)", 349.9],
    ["pokemon", "(PT-BR) Caixa de Booster - Reinado Delta", 389.5],
    ["pokemon", "(PT-BR) Combo de Pacotes de Booster - Reinado Delta", 210],
    ["pokemon", "Booster coleção de 30 Anos Japonês", 55.9],
    ["pokemon", "(PT-BR) Mini Lata - Celebração de 30 Anos", 90],
    ["pokemon", "(PT-BR) Baralho Pré Construído - Espeon ex", 110],
    ["pokemon", "(PT-BR) Box Coleção Mega Forças - Mega Darkrai", 119.9],
    ["pokemon", "(ING) Coleção Treinador Avançado - Pokémon Center", 2600],
  ]);
  assert.deepEqual(onePerType(lista).map((s) => s.price), [1490, 5590, 9000, 11000, 11990, 21000, 34990, 38950]);
});

test("240.3: sem tipos para 8, completa pela ordem de hoje, e acima de R$ 1.000 fica por último", async () => {
  const lista = await selados([
    ["onepiece", "Case OP18", 9000],
    ["onepiece", "Playmat Vol.5", 2000, { featured: true }],
    ["onepiece", "Playmat Vol.2", 875],
    ["onepiece", "Booster Box OP18", 1200],
    ["onepiece", "Booster One Piece OP18", 35],
    ["onepiece", "(ING) Deck Inicial - ST-35", 67.98],
    ["onepiece", "(ING) Deck Inicial - ST-34", 79.97],
  ]);
  const esperado = ["Booster One Piece OP18", "Deck Inicial - ST-35", "Playmat Vol.2", "Deck Inicial - ST-34", "Booster Box OP18"];
  assert.deepEqual(nomes(onePerType(lista)).slice(0, 5), esperado);
  assert.equal(onePerType(lista).length, 7);
  assert.equal(new Set(nomes(onePerType(lista))).size, 7);
  // Com menos lugares, o tipo tem a vez antes de quem só completa.
  assert.deepEqual(nomes(onePerType(lista, 4)), ["Booster One Piece OP18", "Deck Inicial - ST-35", "Playmat Vol.2", "Booster Box OP18"]);
  assert.deepEqual(onePerType([]), []);
});

test("240.3: a pré-venda vem depois do que sai agora, mesmo mais barata", async () => {
  const lista = await selados([
    ["pokemon", "(PT-BR) Blister Pré-venda", 10, { shipsFrom: "2027-02-01" }],
    ["pokemon", "(PT-BR) Blister Unitário", 14.9],
    ["pokemon", "(ING) Coleção Treinador Avançado", 2600],
  ]);
  assert.deepEqual(onePerType(lista).map((s) => s.price), [1490, 260000, 1000]);
});

test("240.3: o preço que o texto promete está sempre na lista do alto", async () => {
  // O mais barato de todos entra mesmo sem tipo conhecido: é o "a partir de" da página do jogo.
  const tipos = ["Blister", "Booster avulso", "Mini Lata", "Deck", "Box Coleção", "Combo de Pacotes", "Double Pack", "Carta Promo", "Booster Box"];
  const lista = await selados([...tipos.map((n, i) => ["onepiece", `${n} ${i}`, 50 + i]), ["onepiece", "Item sem tipo", 5]]);
  const alto = onePerType(lista);
  assert.equal(alto.length, 8);
  assert.equal(alto[0].name, "Item sem tipo");
  const pagina = le(CARTINHAS);
  assert.match(pagina, /blister: cheapest\(shown, /);
  assert.match(pagina, /box: cheapest\(shown, /);
});

test("240.3: só /cartinhas-pokemon e /one-piece-card-game; /pokemon-tcg e a inicial seguem o destaque", () => {
  assert.deepEqual(GAME_HUBS.filter((h) => h.oneOfEach).map((h) => h.path), ["/one-piece-card-game"]);
  assert.match(le(JOGO), /hub\.oneOfEach \? onePerType\(featured\) : featured\.slice\(0, 8\)/);
  assert.match(le(CARTINHAS), /onePerType\(/);
  assert.doesNotMatch(le("app/page.tsx"), /onePerType/);
});
