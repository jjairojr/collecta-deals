import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1083: a busca de presente sem resultado não sugere parte do termo ("anos", "kit"). A frase do
// guia vira o status, logo abaixo do título. A busca comum segue igual. Catálogo inventado; a
// página de busca de verdade, com o catálogo trocado.
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "@/lib/catalog") {
      return {
        url: "data:text/javascript,export const loadCatalog=async()=>globalThis.__g1083Catalog;",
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

const { giftShelf } = await import("../lib/gift-search.ts");
const { giftParts, searchCatalog } = await import("../lib/search.ts");
const { default: SearchPage } = await import("../app/buscar/page.tsx");
const { renderToStaticMarkup } = await import("react-dom/server");

const sealed = (slug, name, reais, extra = {}) => ({
  kind: "sealed", game: "pokemon", gameLabel: "Pokémon", set: "", language: "Português", qty: 2,
  slug, name, price: Math.round(reais * 100), ...extra,
});
// Nomes inventados, no formato do ar. "anos", "kit" e "pikachu" acham produto; as palavras de
// presente não.
const LIST = [
  sealed("box-darkrai", "(PT-BR) Box Mega Forças Mega Darkrai", 119.9),
  sealed("baralho-umbreon", "(PT-BR) Baralho Batalha Umbreon", 110),
  sealed("mini-lata", "(PT-BR) Mini Lata - Celebração de 30 Anos", 90),
  sealed("baralho-espeon", "(PT-BR) Baralho Batalha Espeon", 110),
  sealed("box-pikachu", "(PT-BR) Box Pikachu Teste", 150),
  sealed("kit-sylveon", "(CHN) Kit Colecionável Sylveon", 289.9),
  sealed("blister-45", "(PT-BR) Blister Quádruplo Megaevolução", 45),
];
const catalogOf = (list) => ({
  sealed: list,
  singles: [],
  accessories: [],
  soldOut: { singles: [], sealed: [], accessories: [] },
  redirects: new Map(),
  games: [],
  navGames: [],
  live: false,
});
const CATALOG = catalogOf(LIST);

async function tela(term, catalog = CATALOG) {
  globalThis.__g1083Catalog = catalog;
  const tree = await SearchPage({ searchParams: Promise.resolve({ q: term }) });
  return renderToStaticMarkup(tree).replace(/<!-- -->/g, "");
}
const texto = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const statusDe = (html) => [...html.matchAll(/<p role="status"([^>]*)>([\s\S]*?)<\/p>/g)];
const GUIA = "Procurando um presente? O guia mostra o que comprar por pessoa e por faixa de preço.";
const SHELF_TITLE = "Presentes de R$\u00a060 a R$\u00a0125";

test("G1083.1 presente sem resultado não sugere parte; o status é a frase do guia, 12 px abaixo do título", async () => {
  for (const [term, part] of [["presente menino 10 anos", "anos"], ["kit presente", "kit"]]) {
    const result = searchCatalog(CATALOG, term);
    assert.equal(result.total, 0, term);
    assert.ok(result.parts.includes(part), `${term}: "${part}" acha produto no catálogo de teste`);
    const html = await tela(term);
    assert.doesNotMatch(html, new RegExp(`href="/buscar\\?q=${part}"`), term);
    assert.doesNotMatch(texto(html), /Confira a escrita|busque só uma parte|busque uma palavra só/, term);
    const status = statusDe(html);
    assert.equal(status.length, 1, `${term}: um status só`);
    // G1224+G1225: a frase do guia fica só para o leitor de tela.
    assert.match(status[0][1], /class="sr-only"/, term);
    assert.equal(status[0][2].trim(), GUIA, term);
    // Ordem (G1225): título, frase do guia, botão do guia, prateleira, WhatsApp, Ver por tipo.
    const order = [`Não achamos “${term}”`, GUIA, "VER O GUIA DE PRESENTES", SHELF_TITLE,
      "Está procurando algo específico?", "Ver por tipo"].map((s) => html.indexOf(s));
    assert.ok(order.every((i) => i >= 0), `${term}: ${order}`);
    assert.deepEqual([...order].sort((a, b) => a - b), order, `${term}: ordem dos blocos`);
    assert.doesNotMatch(html, /Em estoque agora/, term);
  }
});

test("G1083.1b com \"até N reais\", a lista do preço fica entre o botão do guia e o WhatsApp", async () => {
  const html = await tela("kit presente até 50 reais");
  assert.equal(searchCatalog(CATALOG, "kit presente até 50 reais").total, 0);
  assert.doesNotMatch(html, /href="\/buscar\?q=kit"/);
  assert.doesNotMatch(texto(html), /Confira a escrita/);
  const order = [GUIA, "VER O GUIA DE PRESENTES", "Em estoque até R$\u00a050,00", "Está procurando algo específico?"]
    .map((s) => html.indexOf(s));
  assert.ok(order.every((i) => i >= 0), String(order));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
});

test("G1083.2 presente 025: sem número e sem \"Confira a escrita\"", async () => {
  const html = await tela("presente 025");
  assert.doesNotMatch(texto(html), /Não temos|Confira a escrita|Nenhuma carta em estoque com o número/);
  assert.equal(statusDe(html).length, 1);
  assert.equal(statusDe(html)[0][2].trim(), GUIA);
});

test("G1083.3 busca comum segue igual: pikachu xyz sugere pikachu", async () => {
  assert.equal(searchCatalog(CATALOG, "pikachu xyz").total, 0);
  const html = await tela("pikachu xyz");
  // G1224: a frase termina em ":" e "pikachu" vira chip.
  assert.match(texto(html), /Confira a escrita ou busque só uma parte:/);
  assert.match(html, /href="\/buscar\?q=pikachu"/);
  assert.doesNotMatch(html, /Procurando um presente\?|VER O GUIA DE PRESENTES/);
  const status = statusDe(html);
  assert.equal(status.length, 1);
  assert.match(status[0][1], /class="mt-3 max-w-\[680px\] text-base leading-8 text-\[#c9c9d1\]"/);
});

test("G1083.4 item repetido no catálogo aparece uma vez só na prateleira de presente", async () => {
  const lata = LIST.find((s) => s.slug === "mini-lata");
  const repetido = catalogOf([...LIST, { ...lata }, { ...lata }]);
  const shelf = giftShelf("presente", repetido);
  const slugs = shelf.list.map((s) => s.slug);
  assert.equal(new Set(slugs).size, slugs.length, slugs.join(","));
  assert.deepEqual(slugs, ["mini-lata", "baralho-umbreon", "baralho-espeon", "box-darkrai"]);
  const html = await tela("presente", repetido);
  const start = html.indexOf(SHELF_TITLE);
  const section = html.slice(start, html.indexOf("</section>", start));
  const links = [...section.matchAll(/<a[^>]+href="\/selado\/mini-lata"/g)].length;
  const once = await tela("presente");
  const s1 = once.slice(once.indexOf(SHELF_TITLE));
  const linksOnce = [...s1.slice(0, s1.indexOf("</section>")).matchAll(/<a[^>]+href="\/selado\/mini-lata"/g)].length;
  assert.ok(linksOnce > 0);
  assert.equal(links, linksOnce, "o card repetido não entra duas vezes");
});

test("G1083.5 presente pokemon charizard: \"Veja o que temos de\" com o nome, um status só, depois o guia", async () => {
  const term = "presente pokemon charizard";
  const charizard = {
    kind: "single", game: "pokemon", gameLabel: "Pokémon", set: "MEW", language: "Português", qty: 1,
    slug: "charizard-teste", name: "Charizard ex", number: "199", condition: "NM", price: 9990,
  };
  const catalog = { ...catalogOf(LIST), singles: [charizard] };
  const result = searchCatalog(catalog, term);
  assert.equal(result.total, 0);
  const html = await tela(term, catalog);
  assert.match(html, /<nav aria-label="Sugestões de busca"[^>]*><a class="[^"]*min-h-11[^"]*" href="\/buscar\?q=[^"]*charizard">/);
  assert.doesNotMatch(texto(html), /Confira a escrita|busque só uma parte/);
  const status = statusDe(html);
  assert.equal(status.length, 1, "um status só");
  assert.match(status[0][1], /class="mt-3 max-w-\[680px\] text-base leading-8 text-\[#c9c9d1\]"/);
  assert.equal(texto(status[0][2]).trim(), "Veja o que temos de:");
  // A frase do guia continua para o leitor de tela, sem ser status (G1224+G1225).
  assert.match(html, new RegExp(`<p class="sr-only">${GUIA.replace(/[?.]/g, "\\$&")}</p>`));
  const order = [`Não achamos “${term}”`, "Veja o que temos de", GUIA, "VER O GUIA DE PRESENTES"].map((s) => html.indexOf(s));
  assert.ok(order.every((i) => i >= 0), String(order));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
});

test("G1083.5b só parte com nome vira sugestão no presente; com uma palavra de nome, a parte fica", () => {
  assert.deepEqual(
    giftParts(["kit", "anos", "10 anos", "Mães", "menino 10", "kit sylveon", "pokemon charizard", "charizard"]),
    ["kit sylveon", "pokemon charizard", "charizard"],
  );
});

// No presente o número é a idade: "pokemon 10" sugere "pokemon", não a carta nº 10. "kit pokemon" fica.
test("G1083.6 presente pokemon 10 anos: a sugestão é \"pokemon\", sem o 10; \"kit pokemon\" fica", async () => {
  assert.deepEqual(giftParts(["pokemon 10", "kit pokemon", "pokemon"]), ["pokemon", "kit pokemon"]);
  assert.deepEqual(giftParts(["kit 10", "menino kit"]), []);
  // Um produto com "Pokémon" e "10" no nome faz de "pokemon 10" uma parte que acha algo.
  const catalog = catalogOf([...LIST, sealed("pacote-10", "(PT-BR) Pokémon Pacote Teste 10 Cartas", 60)]);
  assert.equal(searchCatalog(catalog, "presente pokemon 10 anos").total, 0);
  assert.ok(searchCatalog(catalog, "pokemon 10").total > 0);
  const html = await tela("presente pokemon 10 anos", catalog);
  assert.match(html, /href="\/buscar\?q=pokemon"/);
  assert.doesNotMatch(html, /q=pokemon(%20|\+)10/);
  assert.match(texto(html), /Veja o que temos de:/);
  assert.match(html, /<a class="[^"]*min-h-11[^"]*" href="\/buscar\?q=pokemon">pokemon<\/a>/);
});
