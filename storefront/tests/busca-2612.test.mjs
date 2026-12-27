import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Lote de busca 26/12: G1239 ("op09 009"), G1240 (P-159 do selado), G625 ("zorro"), G616
// ("199/165"), G307 (apelidos One Piece) e G1245 (Pokémon japonês no llms e em
// /cartinhas-pokemon). O catálogo é o do site em 26/12/2026, só com os campos públicos que a
// busca lê (sem preço, estoque nem dado de cliente).
const REACT = import.meta.resolve("react");
const faz = (fonte) => ({ url: `data:text/javascript,${encodeURIComponent(fonte)}`, shortCircuit: true });
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/navigation") {
      return faz(
        "export const notFound = () => { throw new Error('404'); };" +
          "export const redirect = (to) => { throw new Error('redirect ' + to); };" +
          "export const permanentRedirect = (to) => { throw new Error('redirect ' + to); };" +
          "export const useRouter=()=>({push(){},refresh(){},replace(){}});" +
          "export const usePathname=()=>'/';export const useSearchParams=()=>new URLSearchParams();",
      );
    }
    if (spec === "next/link") {
      return faz(`import { createElement } from "${REACT}"; export default ({ href, children, ...r }) => createElement('a', { href, ...r }, children);`);
    }
    if (spec === "next/image") {
      return faz(`import { createElement } from "${REACT}"; export default ({ src, alt }) => createElement('img', { src, alt });`);
    }
    if (/^next\/[a-z-]+$/.test(spec) && spec !== "next/server") {
      return next(`${spec}.js`, ctx);
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (!url.endsWith(".tsx")) {
      return next(url, ctx);
    }
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const { searchCatalog } = await import("../lib/search.ts");
const { printedTotal } = await import("../lib/sets.ts");
const { default: NoResults } = await import("../components/search/NoResults.tsx");
const { CartProvider } = await import("../lib/cart.tsx");
const { createElement } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");

const SITE = JSON.parse(readFileSync(new URL("./busca-2612-catalogo.json", import.meta.url), "utf8"));
const busca = (term, catalog = SITE) => searchCatalog(catalog, term);
const primeiro = (r) => r.order.flatMap((k) => (k === "sealed" ? r.sealed : k === "single" ? r.singles : r.accessories))[0]?.slug ?? null;
const tela = (term) => {
  const { parts, byNumber } = busca(term);
  const props = { term, parts, byNumber, catalog: SITE };
  return renderToStaticMarkup(createElement(CartProvider, null, createElement(NoResults, props))).replace(/<!-- -->/g, "");
};

/* ── As 30 buscas do Explorer e as 7 extras ─────────────────────────────── */

// [termo, total, 1º resultado, correção]. As marcadas mudam neste lote; as outras são as de
// antes, travadas para nada piorar.
const BUSCAS = [
  ["charizrd", 4, "pokemon-charizard-vstar-014-jp-psa-10", "charizard"],
  ["pikahu", 8, "pokemon-pikachu-v-005-25th-anniversary-golden-box-jp-cert-7683-psa-10", "pikachu"],
  ["zorro", 6, "onepiece-roronoa-zoro-006-alternate-art-prb02-006-aa-alternate-art-nm", "zoro"], // G625, antes 0
  ["ivankof", 1, "onepiece-emporio-ivankov-st12-010-nm", "ivankov"],
  ["evolucoes prismaticas", 4, "pokemon-etb-prismatic-evolution", null],
  ["squirtel", 4, "pokemon-squirtle-148-142-148-foil-nm", "squirtle"],
  ["OP09-009", 1, "onepiece-benn-beckman-parallel-op09-009-p-parallel-nm", null],
  ["op09 009", 1, "onepiece-benn-beckman-parallel-op09-009-p-parallel-nm", null], // G1239, antes 6 com Benn em 6º
  ["OP12-063", 1, "onepiece-vinsmoke-reiju-alternate-art-op12-063-aa-alternate-art-nm", null],
  ["ST12-010", 1, "onepiece-emporio-ivankov-st12-010-nm", null],
  ["EB03-055", 1, "onepiece-nico-robin-055-eb03-055-nm", null],
  ["114/108", 1, "pokemon-larvitar-114-108-114-art-rare-jp-nm", null],
  ["P-159", 1, "onepiece-monkey-d-luffy-p-159-shonen-jump-promo-29-aniversario-jp", null], // G1240, antes 0
  ["op06118", 1, "onepiece-roronoa-zoro-reprint-op06-118-re-reprint-nm", null],
  ["barba branca", 3, "onepiece-edward-newgate-treasure-rare-op17-040-tr-treasure-rare-nm", null], // G307, antes 0
  ["shanks ruivo", 4, "onepiece-shanks-004-alternate-art-st16-004-aa-alternate-art-nm", null], // G307, antes 0
  ["pika", 8, "pokemon-pikachu-v-005-25th-anniversary-golden-box-jp-cert-7683-psa-10", null],
  ["kaisa", 1, "riftbound-kai-sa-rebel-showcase-sp4-foil-nm", null],
  ["nami aa", 1, "onepiece-nami-alternate-art-prb02-012-aa-alternate-art-nm", null],
  ["charizard psa 10", 4, "pokemon-charizard-vstar-014-jp-psa-10", null],
  ["prismatic evolutions", 4, "pokemon-etb-prismatic-evolution", null],
  ["phantasmal flames", 5, "pokemon-ing-colecao-treinador-avancado-megaevolucao-2-fogo-fantasmagorico-pokemon-center", null],
  ["ascended heroes", 7, "pokemon-ing-colecao-treinador-avancado-megaevolucao-2-5-herois-excelsos-pokemon-center", null],
  ["terastal festival", 0, null, null], // fora do lote
  ["mega dream", 2, "pokemon-mega-dream-bb", null],
  ["storm emerald", 2, "pokemon-storm-emeralda-with-shrink-jp-nm", null],
  ["etb", 4, "pokemon-ing-colecao-treinador-avancado-megaevolucao-2-fogo-fantasmagorico-pokemon-center", null],
  ["booster box pokemon", 10, "pokemon-30th-jap-booster-box", null],
  ["blister triplo", 5, "pokemon-pt-br-blister-triplo-celebracao-de-30-anos-colecao-com-adesivos-lucario", null],
  ["deck inicial one piece", 2, "onepiece-ing-deck-inicial-st-38-baroque-works-en-nm", null],
  ["199/165", 0, null, null], // G616: só pelo número, abaixo
  ["luffy p-159", 1, "onepiece-monkey-d-luffy-p-159-shonen-jump-promo-29-aniversario-jp", null], // G1240, antes 0
  ["barba negra", 1, "onepiece-marshall-d-teach-093-op09-093-nm", null], // G307, antes 0
  ["whitebeard", 3, "onepiece-edward-newgate-treasure-rare-op17-040-tr-treasure-rare-nm", null], // G307, antes 0
  ["eb03 055", 1, "onepiece-nico-robin-055-eb03-055-nm", null],
  ["st12 010", 1, "onepiece-emporio-ivankov-st12-010-nm", null],
  // O Zoro da OP01 está esgotado: a correção acha "zoro", mas "zoro op01" não tem nada à venda.
  ["zorro op01", 0, null, null],
];

test("as 37 buscas: total, 1º resultado e correção", () => {
  const errado = BUSCAS.flatMap(([term, total, slug, corrected]) => {
    const r = busca(term);
    const tem = [r.total, primeiro(r), r.corrected ?? null];
    return JSON.stringify(tem) === JSON.stringify([total, slug, corrected]) ? [] : [`${term}: ${JSON.stringify(tem)}`];
  });
  assert.deepEqual(errado, []);
});

/* ── G1239 · código separado por espaço ─────────────────────────────────── */

test("G1239: letras com 2 algarismos e um número de 3 viram o código, em qualquer caixa", () => {
  for (const term of ["op09 009", "OP09 009", "op09-009", "op09009"]) {
    assert.deepEqual(busca(term).singles.map((s) => s.slug), busca("OP09-009").singles.map((s) => s.slug), term);
  }
  assert.equal(primeiro(busca("prb02 006")), "onepiece-roronoa-zoro-006-alternate-art-prb02-006-aa-alternate-art-nm");
  assert.equal(primeiro(busca("eb03 055")), primeiro(busca("EB03-055")));
});

test("G1239: o resto do termo fica como era", () => {
  const op18 = busca("op 18");
  assert.equal(op18.total, 17);
  assert.equal(op18.sealed[0].name, "Booster Box One Piece OP18 The Dominance of God");
  assert.equal(busca("op06118").total, 1);
  // Número de 2 algarismos depois do código não junta: "op09 09" não é a carta 009.
  assert.notEqual(busca("op09 09").total, busca("op09-009").total);
});

/* ── G1240 · código de promo do endereço do selado ──────────────────────── */

test("G1240: P-159, p159 e luffy p-159 acham o Meat Luffy; as promos sem código no endereço não", () => {
  const luffy = "onepiece-monkey-d-luffy-p-159-shonen-jump-promo-29-aniversario-jp";
  for (const term of ["P-159", "p159", "p 159", "luffy p-159"]) {
    assert.deepEqual(busca(term).sealed.map((s) => s.slug), [luffy], term);
  }
  assert.equal(busca("p-160").sealed.length, 0);
  // Número solto do endereço não vira código: o deck "st-31" não é "ST31-031".
  const deck = { kind: "sealed", slug: "onepiece-one-piece-st-31", game: "onepiece", name: "Deck Inicial - ST-31", set: "", language: "" };
  const so = { singles: [], sealed: [deck], accessories: [], soldOut: { singles: [], sealed: [], accessories: [] } };
  assert.equal(busca("st31-031", so).total, 0);
});

/* ── G625 · nomes de 4 letras na correção ───────────────────────────────── */

test("G625: com uma letra a mais, o nome de 4 letras da carta é achado", () => {
  for (const [term, fixed] of [["zorro", "zoro"], ["kobby", "koby"], ["tonny", "tony"], ["zorro op15", "zoro op15"]]) {
    const r = busca(term);
    assert.equal(r.corrected, fixed, term);
    assert.ok(r.total > 0, term);
  }
});

test("G625: palavra de produto, plural, 4 letras digitadas e palavra comum seguem como antes", () => {
  const antes = {
    caixa: 48, caixas: 48, selo: 0, selos: 0, deck: 30, decks: 30, lote: 0, lotes: 0, capa: 19, capas: 19,
    gato: 0, gatos: 0, massa: 0, audio: 0, porco: 0, calma: 0,
  };
  for (const [term, total] of Object.entries(antes)) {
    const r = busca(term);
    assert.equal(r.total, total, term);
    assert.equal(r.corrected, undefined, term);
  }
});

/* ── G307 · apelidos One Piece ──────────────────────────────────────────── */

test("G307: Barba Branca, Barba Negra e o Ruivo, só nos próprios personagens", () => {
  const nomes = (term) => [...new Set(busca(term).singles.map((s) => s.name.replace(/\s*\(.*$/, "")))];
  assert.deepEqual(nomes("barba branca"), ["Edward.Newgate"]);
  assert.deepEqual(nomes("whitebeard"), ["Edward.Newgate"]);
  assert.deepEqual(nomes("barba negra"), ["Marshall.D.Teach"]);
  assert.deepEqual(nomes("blackbeard"), ["Marshall.D.Teach"]);
  assert.deepEqual(nomes("shanks ruivo"), ["Shanks"]);
  assert.deepEqual(nomes("akagami"), ["Shanks"]);
  // Só a frase inteira, em qualquer caixa e com outras palavras junto.
  assert.deepEqual(nomes("Barba Branca"), ["Edward.Newgate"]);
  assert.deepEqual(nomes("barba branca op17"), ["Edward.Newgate"]);
});

// ACEITE-676 (Lead, 21984): as palavras soltas dos apelidos não entram no produto nem na
// correção. [total, 1º resultado, correção, esgotados], como a main 1c50b0dd e a117eaec dão
// neste catálogo. No par cbc3bb945498 todas mudavam.
test("ACEITE-676: branca, negra, barba e white/black sozinhas dão o mesmo que a main", () => {
  const MAIN = {
    "deck box branca": [4, "acessorios-gem-commander-box-branco-vermelho", "deck box branco", 0],
    "commander box branca": [4, "acessorios-gem-commander-box-branco-vermelho", "commander box branco", 0],
    branca: [7, "acessorios-gem-commander-box-branco-vermelho", "branco", 0],
    banca: [0, null, null, 0],
    barra: [0, null, null, 0],
    negro: [0, null, null, 0],
    white: [4, "acessorios-gem-shield-dual-matte-white", null, 0],
    black: [17, "acessorios-gem-shield-dual-matte-black", null, 0],
    ruivo: [0, null, null, 0],
    negra: [0, null, null, 0],
    barba: [0, null, null, 1],
    // G625 não passa por cima de palavra de 5 letras a 1 letra de distância.
    zoruo: [1, "pokemon-n-s-zorua-108-art-rare-jp-psa-10", "zorua", 0],
    beloa: [1, "riftbound-death-from-below-186-foil-nm", "below", 0],
  };
  const errado = Object.entries(MAIN).flatMap(([term, esperado]) => {
    const r = busca(term);
    const tem = [r.total, primeiro(r), r.corrected ?? null, r.soldOut.length];
    return JSON.stringify(tem) === JSON.stringify(esperado) ? [] : [`${term}: ${JSON.stringify(tem)}`];
  });
  assert.deepEqual(errado, []);
});

test("ACEITE-676: 025/165 mantém a ordem da main (Iron Leaves antes do Riftbound)", () => {
  assert.deepEqual(
    busca("025/165").byNumber.singles.map((s) => s.slug),
    ["pokemon-iron-leaves-ex-025-162-025-foil-nm", "riftbound-esteemed-hierophant-25-nm"],
  );
});

/* ── G616 · número com o total ──────────────────────────────────────────── */

test("G616: 199/165 abre com a carta da coleção de 165, e ninguém sai da lista", () => {
  const { byNumber } = busca("199/165");
  assert.equal(byNumber.singles[0].slug, "pokemon-charizard-ex-199-special-illustration-rare-psa-10");
  assert.equal(byNumber.sameTotal, 1);
  assert.equal(byNumber.singles.length, 5);
  assert.match(tela("199/165"), /busque com o nome:.*charizard ex 199\/165/);
});

test("G616: sem carta da coleção pedida, a dica fica só com o número", () => {
  const { byNumber } = busca("199/999");
  assert.equal(byNumber.sameTotal, 0);
  // A de coleção sem total conhecido vem antes da de outro total (MEW tem 165).
  assert.equal(byNumber.singles.at(-1).set, "MEW");
  const html = tela("199/999");
  assert.match(html, /busque com o nome da carta e o número 199\/999\./);
  assert.doesNotMatch(html, /busque com o nome:/);
});

test("G616: 203/193 tem as mesmas 4 cartas e GG30/GG70 segue igual", () => {
  const r = busca("203/193").byNumber;
  assert.deepEqual(r.singles.map((s) => s.slug).sort(), [
    "pokemon-erika-s-invitation-203-special-illustration-rare-psa-10",
    "pokemon-iron-leaves-ex-203-en-nm",
    "pokemon-team-rocket-s-meowth-203-en-nm",
    "pokemon-togekiss-203-foil-jp-nm",
  ]);
  assert.equal(r.sameTotal, 0);
  const gg = busca("gg30/gg70").byNumber;
  assert.deepEqual(gg.singles.map((s) => s.slug), ["pokemon-pikachu-gg30-en-nm"]);
  assert.equal(gg.sameTotal, 1);
  assert.match(tela("gg30/gg70"), /busque com o nome:.*pikachu GG30/);
});

test("G616: totais impressos, conferidos na fonte oficial em 26/12/2026", () => {
  assert.equal(printedTotal("pokemon", "MEW"), 165);
  assert.equal(printedTotal("pokemon", "PAL"), 193);
  assert.equal(printedTotal("pokemon", "svi"), 198);
  assert.equal(printedTotal("pokemon", "M2A"), undefined);
  assert.equal(printedTotal("onepiece", "OP09"), undefined);
});

/* ── G1245 · Pokémon japonês no llms e em /cartinhas-pokemon ─────────────── */

// O catálogo de teste do lote 168a, lido pelo mesmo caminho da loja. `sem` tira os selados
// Pokémon em japonês, para ver a página fechada.
process.env.STOREFRONT_API = "https://teste.invalid";
process.env.STOREFRONT_TOKEN = "teste";
const cru = JSON.parse(readFileSync(new URL("./catalogo-168a.json", import.meta.url), "utf8"));
let resposta = JSON.stringify(cru);
globalThis.fetch = async (url) =>
  new URL(String(url)).pathname === "/api/storefront"
    ? new Response(resposta, { headers: { "content-type": "application/json" } })
    : new Response("", { status: 404 });

const { loadCatalog } = await import("../lib/catalog.ts");
const { liveShelves } = await import("../lib/sealed-guide.ts");
const { llmsLines } = await import("../lib/llms.ts");
const { default: CartinhasPage } = await import("../app/cartinhas-pokemon/page.tsx");

const japoneses = (sealed) => liveShelves(sealed, "pokemon").find(({ shelf }) => shelf.slug === "japones")?.items ?? [];
const comJapones = await loadCatalog();
const fora = new Set(japoneses(comJapones.sealed).map((s) => s.slug));
const semJapones = { ...comJapones, sealed: comJapones.sealed.filter((s) => !fora.has(s.slug)) };
const LINHA = "- [Booster japonês de Pokémon](https://www.collectatcg.com.br/selado/pokemon/japones)";

test("G1245: o llms cita a página de Pokémon japonês nas páginas principais, logo depois das cartinhas", () => {
  assert.ok(fora.size >= 2, "o catálogo de teste tem a página aberta");
  const linhas = llmsLines(comJapones);
  const aqui = linhas.findIndex((l) => l.startsWith(LINHA));
  assert.ok(aqui > 0);
  assert.match(linhas[aqui], /: \d+ selados Pokémon em japonês, importados lacrados de origem$/);
  assert.match(linhas[aqui - 1], /\/cartinhas-pokemon\)/);
  const secao = linhas.slice(0, aqui).findLast((l) => l.startsWith("## "));
  assert.equal(secao, "## Páginas principais");
});

test("G1245: sem selado japonês à venda, o llms não cita a página", () => {
  assert.equal(llmsLines(semJapones).some((l) => l.includes("/selado/pokemon/japones")), false);
});

test("G1245: /cartinhas-pokemon leva aos selados em japonês só quando a página está aberta", async () => {
  const html = renderToStaticMarkup(await CartinhasPage()).replace(/<!-- -->/g, "");
  assert.match(html, /Para booster japonês:<\/strong> os <a href="\/selado\/pokemon\/japones"[^>]*>selados Pokémon em japonês<\/a>/);
  resposta = JSON.stringify({ ...cru, items: cru.items.filter((it) => !fora.has(it.slug)) });
  try {
    assert.equal(japoneses((await loadCatalog()).sealed).length, 0, "o catálogo sem japonês");
    const sem = renderToStaticMarkup(await CartinhasPage()).replace(/<!-- -->/g, "");
    assert.doesNotMatch(sem, /Para booster japonês/);
  } finally {
    resposta = JSON.stringify(cru);
  }
});
