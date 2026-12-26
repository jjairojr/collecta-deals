import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1182 a G1185 (design.md, "Sem pedido · 11ª volta"): "tcg" e "game" não barram a busca, a
// "30 anos" também atende por "30th celebration", "onepice" vira "onepiece" e o "Ver por tipo"
// ganha RIFTBOUND. As buscas com erro de escrita que já funcionam ficam iguais.
const faz = (fonte) => ({ url: `data:text/javascript,${encodeURIComponent(fonte)}`, shortCircuit: true });
const REACT = JSON.stringify(import.meta.resolve("react"));
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/link") {
      return faz(`import { createElement } from ${REACT};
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
    if (spec === "@/components/chrome/WhatsAppLink") {
      return faz(`import { createElement } from ${REACT};
        export default ({ href, className, children }) => createElement("a", { href, className }, children);`);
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
const { default: NoResults } = await import("../components/search/NoResults.tsx");

// Selados e acessórios do site em 11/12/2026 (o mesmo arquivo do busca.test.mjs).
const raw = JSON.parse(readFileSync(new URL("./busca-catalogo.json", import.meta.url), "utf8"));
const CATALOG = {
  singles: raw.singles.map((s) => ({ kind: "single", set: "", language: "", ...s })),
  sealed: raw.sealed.map((s) => ({ kind: "sealed", set: "", ...s })),
  accessories: raw.accessories.map((s) => ({ kind: "accessory", game: "acessorios", set: "", ...s })),
  soldOut: { singles: [], sealed: [], accessories: [] },
};

const find = (term) => searchCatalog(CATALOG, term);
const all = (r) => [...r.sealed, ...r.singles, ...r.accessories].map((p) => p.name);

test("G1182: 'tcg' e 'game' são palavras que a busca ignora", () => {
  for (const [com, sem] of [
    ["pokemon tcg", "pokemon"],
    ["booster pokemon tcg", "booster pokemon"],
    ["riftbound tcg", "riftbound"],
    ["one piece game", "one piece"],
  ]) {
    const r = find(com);
    assert.ok(r.total > 0, `${com} acha produto`);
    assert.deepEqual(all(r), all(find(sem)), `${com} acha o mesmo que ${sem}`);
  }
  assert.ok(find("one piece card game").total >= 1, "one piece card game acha produto");
});

test("G1183: 'booster 30th celebration' acha os boosters da coleção de 30 Anos", () => {
  const nomes = all(find("booster 30th celebration"));
  assert.ok(nomes.includes("Booster coleção de 30 Anos Japonês"), nomes.join(" | "));
  assert.ok(nomes.includes("Booster Box Coleção 30 Anos Japonesa"), nomes.join(" | "));
});

test("G1184: 'onepice' acha o mesmo que 'onepiece'; 'lorcana' segue sem resultado", () => {
  const certo = find("onepiece");
  const errado = find("onepice");
  assert.ok(certo.total > 0);
  assert.deepEqual(all(errado), all(certo));
  assert.equal(errado.corrected, "onepiece");
  const lorcana = find("lorcana");
  assert.equal(lorcana.total, 0);
  assert.equal(lorcana.corrected, undefined);
});

// Resultado de hoje, medido no main antes da mudança: [selados, cartas, acessórios, correção].
const HOJE = {
  "30th boster": [2, 0, 0, "30th booster"],
  charizad: [0, 2, 0, "charizard"],
  luffi: [4, 2, 0, "luffy"],
  pokemom: [42, 55, 0, "pokemon"],
  sleve: [0, 0, 18, "sleeve"],
  boster: [16, 0, 0, "booster"],
  etb: [6, 0, 0, undefined],
  "elite trainer box": [6, 0, 0, undefined],
  deckbox: [0, 0, 26, undefined],
  "box japonesa": [4, 0, 0, undefined],
  "30 anos": [13, 27, 0, undefined],
  "pokemon 151": [1, 10, 0, undefined],
  "mew jp": [0, 1, 0, undefined],
};

test("G1182 a G1184: as buscas que já funcionam ficam iguais", () => {
  for (const [term, esperado] of Object.entries(HOJE)) {
    const r = find(term);
    assert.deepEqual([r.sealed.length, r.singles.length, r.accessories.length, r.corrected], esperado, term);
  }
});

const catalogo = (extra) => ({
  ...CATALOG,
  redirects: new Map(), games: [], navGames: [], live: false, freeShippingMinBRL: 0, freeShippingBooster: null,
  pixInSite: true, cardInSite: true,
  ...extra,
});
const porTipo = (cat) => {
  const html = renderToStaticMarkup(h(NoResults, { term: "xyzzy", parts: [], catalog: cat }));
  const nav = html.match(/<nav aria-label="Ver por tipo"[^]*?<\/nav>/)?.[0] ?? "";
  return [...nav.matchAll(/<a href="([^"]+)" class="([^"]*)">([^<]+)<\/a>/g)].map(([, href, cls, label]) => ({ href, cls, label }));
};

test("G1185: 'Ver por tipo' tem RIFTBOUND antes de ACESSORIOS, e o último botão ímpar ocupa a linha no celular", () => {
  const links = porTipo(catalogo());
  assert.deepEqual(
    links.map((l) => l.label),
    ["SELADOS POKEMON", "CARTAS POKEMON", "ONE PIECE", "RIFTBOUND", "ACESSORIOS"],
  );
  assert.equal(links[3].href, "/riftbound");
  assert.ok(links[4].cls.includes("max-sm:col-span-2"), "o 5º botão ocupa a linha no celular");
  assert.ok(links.slice(0, 4).every((l) => !l.cls.includes("col-span")), "os outros não");
});

test("G1185: sem produto de Riftbound, o botão não aparece e 4 botões ficam lado a lado", () => {
  const semRift = catalogo({
    sealed: CATALOG.sealed.filter((s) => s.game !== "riftbound"),
    singles: CATALOG.singles.filter((s) => s.game !== "riftbound"),
  });
  const links = porTipo(semRift);
  assert.deepEqual(links.map((l) => l.label), ["SELADOS POKEMON", "CARTAS POKEMON", "ONE PIECE", "ACESSORIOS"]);
  assert.ok(links.every((l) => !l.cls.includes("col-span")));
});

const gradeDoTipo = (cat) => {
  const html = renderToStaticMarkup(h(NoResults, { term: "xyzzy", parts: [], catalog: cat }));
  const nav = html.match(/<nav aria-label="Ver por tipo"[^]*?<\/nav>/)?.[0] ?? "";
  return (nav.match(/<div class="(grid [^"]*)"/)?.[1] ?? "").split(/\s+/);
};

test("G1185 (13ª volta): com 5 botões, a grade ganha 5 colunas de 1280 para cima; com 4, nada muda", () => {
  const cinco = gradeDoTipo(catalogo());
  for (const c of ["grid-cols-2", "gap-3", "sm:grid-cols-4", "sm:gap-4", "xl:grid-cols-5"]) {
    assert.ok(cinco.includes(c), c);
  }
  assert.ok(!cinco.some((c) => /^(md|lg):grid-cols/.test(c)), "a 1024 continua 4 + 1");
  const quatro = gradeDoTipo(
    catalogo({
      sealed: CATALOG.sealed.filter((s) => s.game !== "riftbound"),
      singles: CATALOG.singles.filter((s) => s.game !== "riftbound"),
    }),
  );
  assert.deepEqual(quatro, ["grid", "grid-cols-2", "gap-3", "sm:grid-cols-4", "sm:gap-4"]);
});
