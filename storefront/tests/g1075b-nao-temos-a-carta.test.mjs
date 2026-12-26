import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1075b: "pikachu 025" sem a carta 025 diz que a carta 025 não tem, em vez de "Confira a
// escrita". Só número de carta com zero na frente, só na tela "Não achamos" e nunca na busca de
// presente. Catálogo inventado; a página de busca de verdade, com o catálogo trocado.
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "@/lib/catalog") {
      return {
        url: "data:text/javascript,export const loadCatalog=async()=>globalThis.__g1075bCatalog;",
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

const { searchCatalog } = await import("../lib/search.ts");
const { default: SearchPage } = await import("../app/buscar/page.tsx");
const { renderToStaticMarkup } = await import("react-dom/server");

let n = 0;
const single = (name, number, set) => ({
  kind: "single", slug: `c${++n}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, sku: `s${n}`,
  game: "pokemon", gameLabel: "Pokémon", name, set, number, condition: "NM", language: "EN", price: 1000 + n, qty: 1,
});
const sealed = (slug, name, reais) => ({
  kind: "sealed", slug, sku: slug, game: "pokemon", gameLabel: "Pokémon", name, set: "", language: "Português",
  qty: 2, price: Math.round(reais * 100),
});
// Nomes inventados, no formato do ar. Pikachu só com o número 005; nenhuma carta 025.
const pikachu = single("Pikachu V", "005", "Vivid Voltage");
const charizard = single("Charizard ex", "006", "Pokemon 151");
const LIST = [
  sealed("booster-teste", "(PT-BR) Booster Avulso Teste", 30),
  sealed("mini-lata", "(PT-BR) Mini Lata - Celebração de 30 Anos", 90),
  sealed("kit-sylveon", "(CHN) Kit Colecionável Sylveon", 289.9),
];
const sleeve = { ...sealed("sleeve-teste", "Sleeve Teste (100 Unidades)", 25), kind: "accessory", game: "acessorios" };
const catalogOf = (singles) => ({
  sealed: LIST,
  singles,
  accessories: [sleeve],
  soldOut: { singles: [], sealed: [], accessories: [] },
  redirects: new Map(),
  games: [],
  navGames: [],
  live: false,
});
const CATALOG = catalogOf([pikachu, charizard]);

async function tela(term, catalog = CATALOG) {
  globalThis.__g1075bCatalog = catalog;
  const tree = await SearchPage({ searchParams: Promise.resolve({ q: term }) });
  return renderToStaticMarkup(tree).replace(/<!-- -->/g, "");
}
// G1224: as sugestões saem da frase e viram chips.
const chips = (html) => [...(/<nav aria-label="Sugestões de busca"[^>]*>([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? "").matchAll(/<a [^>]*>([^<]*)<\/a>/g)].map((m) => m[1]);
const status = (html) => {
  const all = [...html.matchAll(/<p role="status"[^>]*>([\s\S]*?)<\/p>/g)];
  assert.equal(all.length, 1, "uma linha de status");
  return all[0][1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
};

// Caso esperado depois da #435 (G939): com o nome em estoque, "pikachu 025" mostra os Pikachu com
// o aviso da G939, "Não achamos o número 025. Mostrando “pikachu” em estoque.", e nenhum texto A.
// O A fica só para quando a busca cai mesmo no "Não achamos". Aqui a base é a #554, sem a G939,
// por isso o G1075b.1 ainda vê o A. Quem entrar por último entre a #536 e a #563 põe o teste da soma.
test("G1075b.1: \"pikachu 025\" sem a carta 025 diz que não temos a carta e leva ao pikachu", async () => {
  const r = searchCatalog(CATALOG, "pikachu 025");
  assert.equal(r.total, 0);
  assert.deepEqual(r.parts, ["pikachu"]);
  assert.equal(r.missingCardNumber, "025");
  const html = await tela("pikachu 025");
  assert.match(html, /Não achamos “pikachu 025”/);
  assert.equal(status(html), "Não temos a carta 025. Confira o número ou veja o que temos de:");
  assert.deepEqual(chips(html), ["pikachu"]);
  assert.match(html, /<a class="[^"]*min-h-11[^"]*" href="\/buscar\?q=pikachu">pikachu<\/a>/);
  assert.doesNotMatch(html, /Confira a escrita/);
});

test("G1075b.2: \"#025 pikachu\" mostra o número sem o #", async () => {
  assert.equal(searchCatalog(CATALOG, "#025 pikachu").missingCardNumber, "025");
  const html = await tela("#025 pikachu");
  assert.equal(status(html), "Não temos a carta 025. Confira o número ou veja o que temos de:");
  assert.deepEqual(chips(html), ["pikachu"]);
});

// Com uma carta 025 de outro nome no estoque, "#025" acharia essa carta e viraria parte.
test("G1075b.2b: \"#025 pikachu\" com outra carta 025 no estoque não sugere \"#025\"", async () => {
  const outra = catalogOf([pikachu, charizard, single("Iron Leaves ex", "025/162", "Temporal Forces")]);
  for (const term of ["#025 pikachu", "pikachu 025"]) {
    const r = searchCatalog(outra, term);
    assert.equal(r.total, 0, term);
    assert.deepEqual(r.parts, ["pikachu"], term);
    assert.equal(r.missingCardNumber, "025", term);
    const html = await tela(term, outra);
    assert.equal(status(html), "Não temos a carta 025. Confira o número ou veja o que temos de:", term);
    assert.deepEqual(chips(html), ["pikachu"], term);
  }
});

test("G1075b.3: com a carta 025 no estoque, \"025\" acha e não há número faltando", () => {
  const r = searchCatalog(catalogOf([pikachu, charizard, single("Iron Leaves ex", "025/162", "Temporal Forces")]), "025");
  assert.ok(r.total > 0);
  assert.equal(r.missingCardNumber, undefined);
});

test("G1075b.4: \"025\" sem carta 025 mantém o título e diz que não há carta com o número", async () => {
  const html = await tela("025");
  assert.match(html, /Não achamos “025”/);
  assert.equal(
    status(html),
    "Nenhuma carta em estoque com o número 025. Busque com o nome junto, como charizard 025, ou pergunte no WhatsApp.",
  );
  assert.doesNotMatch(html, /Não temos/);
});

test("G1075b.5: \"pikachu 25\", sem zero na frente, fica como hoje", async () => {
  assert.equal(searchCatalog(CATALOG, "pikachu 25").missingCardNumber, undefined);
  const html = await tela("pikachu 25");
  assert.doesNotMatch(html, /Não temos|Nenhuma carta em estoque/);
  assert.equal(status(html), "Confira a escrita ou busque só uma parte:");
  assert.deepEqual(chips(html), ["pikachu"]);
});

test("G1075b.6: \"charizrd 025\", sem parte que ache, fica com o texto de hoje", async () => {
  const html = await tela("charizrd 025");
  assert.equal(status(html), "Confira a escrita ou busque uma palavra só:");
  assert.deepEqual(chips(html), ["booster", "sleeve", "charizard"]);
  assert.doesNotMatch(html, /Não temos|Nenhuma carta em estoque/);
});

test("G1075b: na busca de presente o número não aparece (\"presente 025\", \"kit presente 025\")", async () => {
  for (const term of ["presente 025", "kit presente 025"]) {
    assert.equal(searchCatalog(CATALOG, term).missingCardNumber, "025", term);
    const html = await tela(term);
    assert.match(html, /VER O GUIA DE PRESENTES/, term);
    assert.doesNotMatch(html, /Não temos|Nenhuma carta em estoque|Confira a escrita/, term);
    // Com a G1083 (#562): só a frase do guia é o status, e uma só.
    assert.equal(status(html), "Procurando um presente? O guia mostra o que comprar por pessoa e por faixa de preço.", term);
  }
});

test("G1075b: a mensagem do WhatsApp e o título não mudam", async () => {
  const html = await tela("pikachu 025");
  assert.match(html, /\?text=Ol%C3%A1!%20Procurei%20%22pikachu%20025%22%20no%20site%20e%20n%C3%A3o%20achei\.%20Voc%C3%AAs%20t%C3%AAm%3F"/);
});
