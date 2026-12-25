import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1060 (design.md, "G1060"): com uma aba aberta na busca, o texto de cima conta só a aba, com o
// nome do tipo ("2 selados em estoque"). A aba "Tudo" e a busca de 1 tipo só ficam com o total,
// como hoje. Catálogo inventado.
const faz = (fonte) => ({ url: `data:text/javascript,${encodeURIComponent(fonte)}`, shortCircuit: true });
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/link") {
      return faz(`import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
        export default ({ href, children, prefetch, ...p }) => createElement("a", { href, ...p }, children);`);
    }
    if (spec === "next/image") {
      return faz("export default () => null");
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
const { searchCatalog } = await import("../lib/search.ts");
const { default: Results } = await import("../components/search/Results.tsx");

let n = 0;
const carta = (name) => ({
  kind: "single", slug: `carta-${++n}`, sku: `c${n}`, game: "pokemon", gameLabel: "Pokémon", name, set: "MEW",
  number: `${n}/165`, condition: "NM", language: "EN", price: 1990, qty: 1,
});
const selado = (name, extra = {}) => ({
  kind: "sealed", slug: `selado-${++n}`, sku: `s${n}`, game: "pokemon", gameLabel: "Pokémon", name, set: "",
  meta: "", price: 80000, qty: 2, ...extra,
});
const acessorio = (name) => ({ ...selado(name), kind: "accessory", game: "acessorios", gameLabel: "Acessórios" });
const catalogo = ({ singles = [], sealed = [], accessories = [] } = {}) => ({
  singles, sealed, accessories,
  soldOut: { singles: [], sealed: [], accessories: [] },
  redirects: new Map(), games: [], navGames: [], live: false, freeShippingMinBRL: 0, freeShippingBooster: null,
  pixInSite: true, cardInSite: true,
});
const varios = (fazer, qtd, nome) => Array.from({ length: qtd }, (_, i) => fazer(`${nome} Kanto ${i + 1}`));

const texto = (html) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
const tela = (cat, tipo) => {
  const result = searchCatalog(cat, "kanto");
  return renderToStaticMarkup(h(Results, { term: "kanto", result, tipo, ordem: "" }));
};
// O texto de cima (role="status") e as abas, como aparecem.
const status = (html) => texto(html.match(/<p role="status"[^>]*>([\s\S]*?)<\/p>/)[1]);
const abas = (html) => [...html.matchAll(/<a [^>]*>([^<]*(?:<!-- -->)?[^<]*<span[^>]*>[^<]*<\/span>)<\/a>/g)].map((m) => texto(m[1]));

// 2 selados + 13 cartas: a busca "151" de hoje.
const MISTO = catalogo({ sealed: varios(selado, 2, "Booster Box"), singles: varios(carta, 13, "Pikachu") });

test("G1060.1: aba Selados aberta mostra a contagem da aba; a aba Tudo continua com o total", () => {
  const html = tela(MISTO, "selados");
  assert.equal(status(html), "2 selados em estoque");
  assert.deepEqual(abas(html), ["Tudo 15", "Selados 2", "Cartas 13"]);
  // Sem aba aberta, o total de hoje.
  assert.equal(status(tela(MISTO, "")), "15 produtos em estoque");
});

test("G1060.2: 1 só na aba fica no singular", () => {
  const cat = catalogo({ sealed: varios(selado, 1, "Booster Box"), singles: varios(carta, 3, "Pikachu") });
  assert.equal(status(tela(cat, "selados")), "1 selado em estoque");
  const uma = catalogo({ sealed: varios(selado, 3, "Booster Box"), singles: varios(carta, 1, "Pikachu") });
  assert.equal(status(tela(uma, "cartas")), "1 carta em estoque");
  const um = catalogo({ sealed: varios(selado, 3, "Booster Box"), accessories: varios(acessorio, 1, "Sleeve") });
  assert.equal(status(tela(um, "acessorios")), "1 acessório em estoque");
});

test("G1060.3: aba Cartas e aba Acessórios dizem o tipo, com ponto de milhar", () => {
  assert.equal(status(tela(MISTO, "cartas")), "13 cartas em estoque");
  const cat = catalogo({ sealed: varios(selado, 2, "Booster Box"), accessories: varios(acessorio, 1684, "Sleeve") });
  assert.equal(status(tela(cat, "acessorios")), "1.684 acessórios em estoque");
  assert.equal(status(tela(cat, "")), "1.686 produtos em estoque");
});

test("G1060.4: sem abas (1 tipo só) fica com o total, como hoje, mesmo com tipo= na URL", () => {
  const so = catalogo({ sealed: varios(selado, 4, "Booster Box") });
  assert.equal(status(tela(so, "")), "4 produtos em estoque");
  assert.equal(status(tela(so, "selados")), "4 produtos em estoque");
  assert.deepEqual(abas(tela(so, "selados")), [], "sem barra de abas");
  const umSo = catalogo({ singles: varios(carta, 1, "Pikachu") });
  assert.equal(status(tela(umSo, "cartas")), "1 produto em estoque");
});

test("G1060.5: \"à venda\" só quando a lista da aba tem pré-venda", () => {
  const cat = catalogo({
    sealed: [selado("Booster Box Kanto Pré", { shipsFrom: "2027-01-15" })],
    singles: varios(carta, 3, "Pikachu"),
  });
  assert.equal(status(tela(cat, "cartas")), "3 cartas em estoque");
  assert.equal(status(tela(cat, "selados")), "1 selado à venda");
  assert.equal(status(tela(cat, "")), "4 produtos à venda");
});

test("G1060.6: tipo= de uma aba que não existe cai em Tudo e mostra o total", () => {
  const html = tela(MISTO, "acessorios");
  assert.equal(status(html), "15 produtos em estoque");
  assert.equal(status(tela(MISTO, "xyz")), "15 produtos em estoque");
  assert.match(html, /aria-current="page"[^>]*>Tudo/);
});
