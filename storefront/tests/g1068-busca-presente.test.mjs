import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1068: a busca de presente sem resultado mostra a prateleira do guia (guides.ts:842) no lugar
// do "Em estoque agora". One Piece só com One Piece. "até N reais" e "xyzabc" seguem iguais.
// Catálogo inventado; a página de busca de verdade, com o catálogo trocado.
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "@/lib/catalog") {
      return {
        url: "data:text/javascript,export const loadCatalog=async()=>globalThis.__g1068Catalog;",
        shortCircuit: true,
      };
    }
    if (spec === "next/navigation") {
      return {
        url:
          "data:text/javascript,export const useRouter=()=>({push(){},refresh(){},replace(){}});" +
          "export const usePathname=()=>'/buscar';export const useSearchParams=()=>new URLSearchParams();" +
          "export const notFound=()=>{throw new Error('notFound')};export const redirect=()=>{throw new Error('redirect')};",
        shortCircuit: true,
      };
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

const { giftShelf, GIFT_SHELF_SHOWN } = await import("../lib/gift-search.ts");
const { guideBySlug, shelfProducts } = await import("../lib/guides.ts");
const { isGiftSearch, searchCatalog } = await import("../lib/search.ts");
const { brl } = await import("../lib/format.ts");
const { default: SearchPage } = await import("../app/buscar/page.tsx");
const { renderToStaticMarkup } = await import("react-dom/server");

const sealed = (slug, name, reais, extra = {}) => ({
  kind: "sealed", game: "pokemon", gameLabel: "Pokémon", set: "", language: "Português", qty: 2,
  slug, name, price: Math.round(reais * 100), ...extra,
});
const op = (slug, name, reais, extra = {}) =>
  sealed(slug, name, reais, { game: "onepiece", gameLabel: "One Piece", language: "Inglês", ...extra });

// Nomes inventados, no formato do ar. Nenhum tem as palavras de presente.
const POKEMON = [
  sealed("box-darkrai", "(PT-BR) Box Mega Forças Mega Darkrai", 119.9),
  sealed("baralho-umbreon", "(PT-BR) Baralho Batalha Umbreon", 110),
  sealed("mini-lata", "(PT-BR) Mini Lata - Celebração de 30 Anos", 90),
  sealed("baralho-espeon", "(PT-BR) Baralho Batalha Espeon", 110),
  sealed("box-125", "(PT-BR) Box Teste Cento e Vinte e Cinco", 125),
  sealed("liga", "(PT-BR) Baralho Batalha de Liga Teste", 100),
  sealed("desafio", "(PT-BR) Desafio Estratégico - Megaevolução", 100),
  sealed("sessenta", "(PT-BR) Blister Sessenta Exato", 60),
  sealed("ing", "(ING) Box Inglês Teste", 95, { language: "Inglês" }),
  sealed("fora", "(PT-BR) Box Vem de Fora", 95, { shipsFrom: "EUA" }),
  sealed("zerado", "(PT-BR) Box Zerado", 95, { qty: 0 }),
  sealed("booster-30-jp", "Booster coleção de 30 Anos Japonês", 55.9),
  sealed("kit-sylveon", "(CHN) Kit Colecionável Sylveon", 289.9, { featured: true }),
  sealed("blister-45", "(PT-BR) Blister Quádruplo Megaevolução", 45),
];
const ONE_PIECE = [
  op("st-37", "Deck Inicial One Piece ST-37", 110),
  op("st-34", "Deck Inicial One Piece ST-34", 79.9, { language: "Japonês" }),
  op("st-38", "Deck Inicial One Piece ST-38", 120),
  op("st-35", "Deck Inicial One Piece ST-35", 79.9),
  op("st-36", "Deck Inicial One Piece ST-36", 79.9),
  op("op-acima", "Box One Piece Acima", 125.01),
  op("booster-op18", "Booster One Piece OP18 The Dominance of God", 35),
  op("box-op18", "Booster Box One Piece OP18 The Dominance of God", 800),
];
const catalogOf = (list, soldOut = []) => ({
  sealed: list,
  singles: [],
  accessories: [],
  soldOut: { singles: [], sealed: soldOut, accessories: [] },
  redirects: new Map(),
  games: [],
  navGames: [],
  live: false,
});
const CATALOG = catalogOf([...POKEMON, ...ONE_PIECE]);

async function tela(term, catalog = CATALOG) {
  globalThis.__g1068Catalog = catalog;
  const tree = await SearchPage({ searchParams: Promise.resolve({ q: term }) });
  return renderToStaticMarkup(tree).replace(/<!-- -->/g, "");
}
const texto = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
// Os produtos da faixa, na ordem da tela, pelo link do card.
const naTela = (html, titulo) => {
  const start = html.indexOf(titulo);
  if (start < 0) {
    return undefined;
  }
  const section = html.slice(start, html.indexOf("</section>", start));
  return [...new Set([...section.matchAll(/href="\/selado\/([^"/?#]+)"/g)].map((m) => m[1]))];
};
const POKEMON_TITLE = "Presentes até R$\u00a0100";
const OP_TITLE = "Presentes de One Piece de R$\u00a060 a R$\u00a0125";
// G1246: a prateleira do guia vai até R$ 100, sem piso, do mais caro para o mais barato.
const POKEMON_4 = ["mini-lata", "sessenta", "booster-30-jp", "blister-45"];

test("G1068.1 as palavras novas ligam a busca de presente, inteiras e sem acento", () => {
  for (const term of ["criança", "CRIANCAS", "infantil", "pokemon barato", "baratas", "Iniciante", "iniciantes",
    "começar", "comecando", "presente", "natalinas"]) {
    assert.equal(isGiftSearch(term), true, term);
  }
  for (const term of ["xyzabc", "kit", "caixa", "lata", "deck", "baratissimo", "iniciais", "comeca", "criancice", "infantis", "superbarato", "recomeçar"]) {
    assert.equal(isGiftSearch(term), false, term);
  }
});

test("G1068.2 presente, criança, barato e iniciante sem resultado mostram a faixa de Pokémon, 4 do mais caro até R$ 100", async () => {
  for (const term of ["carta pokemon criança", "pokemon barato", "deck pokemon iniciante", "presente pokemon", "presente", "criança"]) {
    assert.equal(searchCatalog(CATALOG, term).total, 0, `${term} não pode achar produto no catálogo de teste`);
    const html = await tela(term);
    assert.deepEqual(naTela(html, POKEMON_TITLE), POKEMON_4, term);
    assert.doesNotMatch(html, /Em estoque agora/, term);
    assert.doesNotMatch(html, /One Piece de R\$/, term);
    assert.match(html, /VER O GUIA DE PRESENTES/, term);
    assert.match(html, /<section class="mt-11">/, term);
  }
  // A mesma prateleira do guia, cortada em 4.
  const guia = shelfProducts(guideBySlug("presente-pokemon-ate-100").shelf, POKEMON.filter((s) => s.qty > 0), []);
  assert.deepEqual(guia.slice(0, GIFT_SHELF_SHOWN).map((s) => s.slug), POKEMON_4);
  assert.equal(GIFT_SHELF_SHOWN, 4);
});

test("G1068.3 One Piece no termo traz só One Piece, com o corte do guia e de qualquer idioma", async () => {
  for (const term of ["one piece card presente", "one piece presente", "one peace presente", "onepiece presente"]) {
    assert.equal(searchCatalog(CATALOG, term).total, 0, `${term} não pode achar produto no catálogo de teste`);
    const html = await tela(term);
    assert.deepEqual(naTela(html, OP_TITLE), ["st-34", "st-35", "st-36", "st-37"], term);
    assert.equal(naTela(html, POKEMON_TITLE), undefined, term);
    assert.doesNotMatch(html, /Em estoque agora/, term);
  }
  // Fora do corte: R$ 125,01, o booster de R$ 35 e a box de R$ 800. Sem estoque, de fora ou esgotado também.
  const corte = giftShelf("one piece presente", catalogOf([
    op("a", "OP A", 60), op("b", "OP B", 60.01), op("c", "OP C", 125), op("d", "OP D", 125.01),
    op("e", "OP E", 90, { qty: 0 }), op("f", "OP F", 90, { shipsFrom: "Japão" }), op("g", "OP G", 90, { soldOut: true }),
    sealed("h", "Pokémon H", 90),
  ]));
  assert.deepEqual(corte.list.map((s) => s.slug), ["b", "c"]);
  // Sem One Piece no corte: fica o de hoje, nunca a prateleira de Pokémon.
  const semOP = catalogOf([...POKEMON, op("booster-op18", "Booster One Piece OP18", 35)]);
  assert.equal(giftShelf("one piece presente", semOP), undefined);
  const html = await tela("one piece presente", semOP);
  assert.match(html, /Em estoque agora/);
  assert.equal(naTela(html, POKEMON_TITLE), undefined);
  assert.equal(naTela(html, OP_TITLE), undefined);
});

test("G1068.4 xyzabc fica igual a hoje", async () => {
  const html = await tela("xyzabc");
  assert.equal(giftShelf("xyzabc", CATALOG), undefined);
  assert.match(texto(html), /Não achamos “xyzabc”/);
  assert.match(texto(html), /Confira a escrita/);
  assert.match(html, /Em estoque agora/);
  assert.doesNotMatch(html, /Presentes até R\$|Presentes de/);
  assert.doesNotMatch(html, /VER O GUIA DE PRESENTES/);
});

test("G1068.5 com \"até N reais\" vale a lista até o preço; sem nada no preço, o Em estoque agora", async () => {
  const ate50 = await tela("presente até 50 reais");
  assert.match(ate50, /Em estoque até R\$\u00a050,00/);
  assert.match(ate50, /href="\/selado\/blister-45"/);
  assert.doesNotMatch(ate50, /Presentes até R\$|Presentes de|Em estoque agora/);
  for (const term of ["presente até 20 reais", "presente até 100"]) {
    assert.equal(giftShelf(term, CATALOG), undefined, term);
  }
  const ate20 = await tela("presente até 20 reais");
  assert.match(ate20, /Em estoque agora/);
  assert.doesNotMatch(ate20, /Presentes até R\$|Presentes de|Em estoque até/);
  const ate100 = await tela("presente até 100");
  assert.match(ate100, /Em estoque até R\$\u00a0100,00/);
  assert.doesNotMatch(ate100, /Presentes até R\$|Presentes de|Em estoque agora/);
});

test("G1068.6 prateleira vazia ou termo com esgotado: igual a hoje", async () => {
  const vazio = catalogOf(POKEMON.map((s) => ({ ...s, qty: 0 })).concat(sealed("caro", "(PT-BR) Box Caro", 300)));
  assert.equal(giftShelf("presente", vazio), undefined);
  const html = await tela("presente", vazio);
  assert.match(html, /Em estoque agora/);
  assert.doesNotMatch(html, /Presentes até R\$|Presentes de/);

  const gone = catalogOf([...POKEMON], [sealed("kit-natal", "Kit de Natal Pokémon Esgotado", 99, { qty: 0, soldOut: true })]);
  const result = searchCatalog(gone, "kit de natal");
  assert.equal(result.total, 0);
  assert.ok(result.soldOut.length > 0);
  const esgotado = await tela("kit de natal", gone);
  assert.match(esgotado, /Em estoque agora/);
  assert.doesNotMatch(esgotado, /Presentes até R\$|Presentes de/);
});

test("G1068.7 termo que acha produto fica igual a hoje", async () => {
  for (const term of ["deck", "lata", "mini lata"]) {
    assert.ok(searchCatalog(CATALOG, term).total > 0, term);
    const html = await tela(term);
    assert.doesNotMatch(html, /Presentes até R\$|Presentes de|Em estoque agora|Não achamos/, term);
  }
});

test("G1068.8 nenhum preço muda: o card traz o preço do produto, e a medição tem nome próprio", async () => {
  const shelf = giftShelf("presente", CATALOG);
  for (const item of shelf.list) {
    assert.ok(CATALOG.sealed.includes(item), "o mesmo objeto do catálogo, sem cópia");
  }
  const html = await tela("presente");
  const faixa = html.slice(html.indexOf(POKEMON_TITLE));
  for (const item of shelf.list) {
    assert.ok(faixa.includes(brl(item.price).replace(/\s/g, "\u00a0")) || faixa.includes(brl(item.price)), item.slug);
  }
  assert.deepEqual(shelf.list.map((s) => s.price), [9000, 6000, 5590, 4500]);
  const src = readFileSync(new URL("../components/search/GiftSearchShelf.tsx", import.meta.url), "utf8");
  assert.match(src, /listId="busca_presente" listName="Busca: presentes de R\$ 60 a R\$ 125"/);
  assert.match(src, /<section className="mt-11">/);
});
