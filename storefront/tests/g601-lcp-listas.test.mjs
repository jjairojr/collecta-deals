import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G601: nas listas (/singles, /selado, /acessorios e busca) a foto do 1º card é o maior elemento
// da 1ª tela. Só os 2 primeiros cards de cada lista carregam a foto na hora, com prioridade alta;
// com isso o React já põe o pedido da foto no <head> (abre cedo a conexão com o servidor da
// foto, que nas cartas é de fora do site). Do 3º em diante, e
// nas grades do meio ou do fim da página, a foto continua esperando a rolagem. Catálogo inventado.
const faz = (fonte) => ({ url: `data:text/javascript,${encodeURIComponent(fonte)}`, shortCircuit: true });
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/link") {
      return faz(`import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
        export default ({ href, children, prefetch, ...p }) => createElement("a", { href, ...p }, children);`);
    }
    if (spec === "next/image") {
      return faz(`import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
        export default ({ src, priority }) => createElement("img", { src, "data-next-priority": String(!!priority) });`);
    }
    if (spec === "next/navigation") {
      return faz(`export const useSearchParams = () => new URLSearchParams("");
        export const useRouter = () => ({ replace() {}, push() {} }); export const usePathname = () => "/buscar";`);
    }
    if (spec === "@/lib/cart") {
      return faz(`const n = () => {}; export const useCart = () => ({ lines: [], soldOut: [], count: 0, total: 0,
        lastAdded: null, add: n, ensure: n, setQty: n, remove: n, clear: n, settle: n, reprice: n, cap: n });`);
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

const { createElement: h } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { default: SealedGrid } = await import("../components/SealedGrid.tsx");
const { default: SingleCard } = await import("../components/SingleCard.tsx");
const { default: SortableSealedGrid } = await import("../components/sealed/SortableSealedGrid.tsx");
const { default: Results } = await import("../components/search/Results.tsx");
const { searchCatalog } = await import("../lib/search.ts");
const { LIST_PRIORITY } = await import("../lib/list-priority.ts");

const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

let n = 0;
const FOTO = (i) => `https://fotos.invalid/inventada-${i}.jpg`;
const carta = (name, extra = {}) => {
  n += 1;
  return {
    kind: "single", slug: `carta-${n}`, sku: `c${n}`, game: "onepiece", gameLabel: "One Piece", name, set: "OP99",
    number: `OP99-${String(n).padStart(3, "0")}`, condition: "NM", language: "EN", price: 1990, qty: 1, imageURL: FOTO(n),
    ...extra,
  };
};
const selado = (name, extra = {}) => {
  n += 1;
  return {
    kind: "sealed", slug: `selado-${n}`, sku: `s${n}`, game: "onepiece", gameLabel: "One Piece", name, set: "", meta: "",
    price: 80000, qty: 2, imageURL: FOTO(n), ...extra,
  };
};
const catalogo = ({ singles = [], sealed = [], accessories = [] } = {}) => ({
  singles, sealed, accessories, soldOut: { singles: [], sealed: [], accessories: [] },
  redirects: new Map(), games: [], navGames: [], live: false, freeShippingMinBRL: 0, freeShippingBooster: null,
  pixInSite: true, cardInSite: true,
});

// As <img> dos cards, na ordem da página.
const fotos = (html) =>
  [...html.matchAll(/<img [^>]*>/g)].map(([tag]) => ({
    src: tag.match(/src="([^"]*)"/)?.[1],
    loading: tag.match(/loading="([^"]*)"/)?.[1],
    prioridade: tag.match(/fetchPriority="([^"]*)"/i)?.[1],
    next: tag.match(/data-next-priority="([^"]*)"/)?.[1],
  }));
const preloads = (html) => [...html.matchAll(/<link rel="preload"[^>]*href="([^"]*)"[^>]*>/g)].map((m) => m[1]);

const naHora = (f) => f.loading === "eager" && f.prioridade === "high";
const naRolagem = (f) => f.loading === "lazy" && f.prioridade === "auto";

test("G601.1: lista de selados com priorityCount 2: os 2 primeiros na hora, o 3º e o 4º na rolagem", () => {
  assert.equal(LIST_PRIORITY, 2);
  const list = [selado("Caixa A"), selado("Caixa B"), selado("Caixa C"), selado("Caixa D")];
  const html = renderToStaticMarkup(h(SealedGrid, { list, priorityCount: LIST_PRIORITY }));
  const f = fotos(html);
  assert.equal(f.length, 4);
  assert.deepEqual(f.map(naHora), [true, true, false, false]);
  assert.ok(f.slice(2).every(naRolagem), "do 3º em diante continua lazy");
  assert.deepEqual(preloads(html), [list[0].imageURL, list[1].imageURL], "pedido no head só das 2 primeiras fotos");
});

test("G601.2: grade sem priorityCount (produto, guia, prateleiras da busca vazia) continua toda na rolagem", () => {
  const list = [selado("Caixa E"), selado("Caixa F"), selado("Caixa G")];
  const html = renderToStaticMarkup(h(SealedGrid, { list }));
  assert.ok(fotos(html).every(naRolagem));
  assert.deepEqual(preloads(html), []);
});

test("G601.3: card de carta com priority pede a foto de fora do site no head; sem priority, não", () => {
  const c = carta("Luffy Inventado");
  const com = renderToStaticMarkup(h(SingleCard, { item: c, showLanguage: true, priority: true }));
  assert.ok(naHora(fotos(com)[0]));
  assert.deepEqual(preloads(com), [c.imageURL]);
  assert.match(com, /<link rel="preload"[^>]*fetchPriority="high"/i);
  const sem = renderToStaticMarkup(h(SingleCard, { item: c, showLanguage: true }));
  assert.ok(naRolagem(fotos(sem)[0]));
  assert.deepEqual(preloads(sem), []);
});

test("G601.4: foto própria do selado (next/image) recebe priority só nos 2 primeiros", () => {
  const list = [1, 2, 3].map((i) => selado(`Caixa própria ${i}`, { imageURL: `/api/item-photos/inventada-${i}.jpg` }));
  const html = renderToStaticMarkup(h(SealedGrid, { list, priorityCount: LIST_PRIORITY }));
  assert.deepEqual(fotos(html).map((f) => f.next), ["true", "true", "false"]);
});

test("G601.5: busca só de cartas (lista com filtros) prioriza as 2 primeiras", () => {
  const singles = [1, 2, 3, 4].map((i) => carta(`Zorinho Inventado ${i}`));
  const term = "zorinho";
  const result = searchCatalog(catalogo({ singles }), term);
  assert.equal(result.singles.length, 4);
  const html = renderToStaticMarkup(h(Results, { term, result, tipo: "", ordem: "" }));
  const f = fotos(html);
  assert.equal(f.length, 4);
  assert.deepEqual(f.map(naHora), [true, true, false, false]);
  assert.equal(preloads(html).length, 2);
});

test("G601.6: busca com dois tipos: só os 2 primeiros da 1ª grade; a 2ª grade fica na rolagem", () => {
  const singles = [1, 2, 3].map((i) => carta(`Namizinha Inventada ${i}`));
  const sealed = [1, 2, 3].map((i) => selado(`Box Namizinha Inventada ${i}`));
  const term = "namizinha";
  const result = searchCatalog(catalogo({ singles, sealed }), term);
  assert.ok(result.singles.length === 3 && result.sealed.length === 3);
  const html = renderToStaticMarkup(h(Results, { term, result, tipo: "", ordem: "" }));
  const f = fotos(html);
  assert.equal(f.length, 6);
  assert.deepEqual(f.map(naHora), [true, true, false, false, false, false]);
  assert.equal(preloads(html).length, 2);
});

test("G601.7: as páginas de lista passam a prioridade; as grades do meio da página, não", () => {
  for (const f of [
    "app/selado/page.tsx",
    "app/selado/[slug]/page.tsx",
    "app/acessorios/page.tsx",
    "app/acessorios/[categoria]/page.tsx",
  ]) {
    assert.equal(le(f).split("priorityCount={LIST_PRIORITY}").length, 2, `${f}: uma lista com prioridade`);
  }
  assert.equal(le("app/selado/[slug]/[colecao]/page.tsx").split("priorityCount={LIST_PRIORITY}").length, 3);
  // A grade "Mais produtos de ..." no fim da página do selado continua sem prioridade.
  assert.match(le("app/selado/[slug]/page.tsx"), /<SealedGrid list=\{others\} listId="selado_mesma_colecao"[^/]*\/>/);
  assert.doesNotMatch(le("app/selado/[slug]/page.tsx"), /listId="selado_mesma_colecao"[^/]*priorityCount/);
  for (const f of ["app/guia/[slug]/page.tsx", "components/search/InStockNow.tsx", "app/page.tsx", "app/carta/[slug]/page.tsx"]) {
    assert.doesNotMatch(le(f), /priority/, `${f}: sem prioridade`);
  }
  assert.match(le("components/singles/SinglesBrowse.tsx"), /priority=\{i < LIST_PRIORITY\}/);
});

test("G601.8: /selado e /selado/[jogo] usam a grade com ordem: ela repassa a prioridade dos 2 primeiros", () => {
  const list = [selado("Caixa H"), selado("Caixa I"), selado("Caixa J")];
  const html = renderToStaticMarkup(h(SortableSealedGrid, { list, listId: "selado", listName: "Selados", priorityCount: LIST_PRIORITY }));
  const f = fotos(html);
  assert.equal(f.length, 3);
  assert.deepEqual(f.map(naHora), [true, true, false]);
  assert.equal(preloads(html).length, 2);
  // Sem priorityCount, a grade com ordem fica toda na rolagem.
  assert.ok(fotos(renderToStaticMarkup(h(SortableSealedGrid, { list }))).every(naRolagem));
});

test("G601.9: busca com a aba de um tipo aberta (?tipo=): a grade aberta prioriza as 2 primeiras", () => {
  const singles = [1, 2].map((i) => carta(`Usopinho Inventado ${i}`));
  const sealed = [1, 2, 3, 4, 5].map((i) => selado(`Box Usopinho Inventado ${i}`));
  const term = "usopinho";
  const result = searchCatalog(catalogo({ singles, sealed }), term);
  assert.ok(result.order.length === 2 && result.sealed.length === 5);
  const html = renderToStaticMarkup(h(Results, { term, result, tipo: "selados", ordem: "" }));
  const f = fotos(html);
  assert.equal(f.length, 5, "só a aba aberta");
  assert.deepEqual(f.map(naHora), [true, true, false, false, false]);
  assert.equal(preloads(html).length, 2);
  // Busca que só acha selados também abre direto essa grade.
  const soSelado = searchCatalog(catalogo({ sealed }), term);
  assert.equal(soSelado.order.length, 1);
  const so = fotos(renderToStaticMarkup(h(Results, { term, result: soSelado, tipo: "", ordem: "" })));
  assert.deepEqual(so.map(naHora), [true, true, false, false, false]);
});
