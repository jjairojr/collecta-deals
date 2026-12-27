import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1361 (Designer, CEO SIM): até 10/01 a home abre com "Boosters avulsos", os selados em estoque
// da regra da busca "booster avulso" (SEALED_NICKNAMES), do menor preço, até 4. Com menos de 2,
// some. De 11/01 às 00h00 (Brasília) some também. O "VER TODOS ›" abre a mesma lista em "Menor
// preço". Catálogo inventado, com nomes no formato do ar.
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
        export const useRouter = () => ({ replace() {}, push() {}, refresh() {} }); export const usePathname = () => "/buscar";
        export const notFound = () => { throw new Error("notFound"); }; export const redirect = () => { throw new Error("redirect"); };`);
    }
    if (spec === "@/lib/cart") {
      return faz(`const n = () => {}; export const useCart = () => ({ lines: [], soldOut: [], count: 0, total: 0,
        lastAdded: null, add: n, ensure: n, setQty: n, remove: n, clear: n, settle: n, reprice: n, cap: n });
        export const CartProvider = ({ children }) => children;`);
    }
    if (spec === "@/lib/catalog") {
      return faz("export const loadCatalog = async () => globalThis.__g1361Catalog;");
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

const { createElement: h } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { isSingleBooster, SEALED_NICKNAMES, searchCatalog } = await import("../lib/search.ts");
const { storeNow } = await import("../lib/preorder.ts");
const { BOOSTERS_ROW_HREF, boostersRow, showBoostersRow } = await import("../lib/boosters-row.ts");
const { default: BoostersRow } = await import("../components/home/BoostersRow.tsx");
const { default: SearchPage } = await import("../app/buscar/page.tsx");

const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

const selado = (slug, name, reais, extra = {}) => ({
  kind: "sealed", slug, sku: slug, game: "pokemon", gameLabel: "Pokémon", set: "", meta: "", language: "Português",
  qty: 2, name, price: Math.round(reais * 100), imageURL: `https://fotos.invalid/${slug}.jpg`, ...extra,
});
// Fora da ordem de preço. Os 8 da lista do Designer (27/12), mais o que não é booster avulso.
const BOOSTERS = [
  selado("booster-30-jp", "Booster 30 Anos JP", 54.9),
  selado("box-op18", "Booster Box One Piece OP18", 800, { game: "onepiece", gameLabel: "One Piece" }),
  selado("booster-reinado", "Booster Avulso - Megaevolução - Reinado Delta", 10.9),
  selado("booster-op18", "Booster OP18", 35, { game: "onepiece", gameLabel: "One Piece" }),
  selado("display-teste", "Booster Display Riftbound Teste", 600, { game: "riftbound", gameLabel: "Riftbound" }),
  selado("booster-storm", "Booster Storm Emeralda", 22.9),
  selado("caixa-booster", "Caixa de Booster - Teste", 300),
  selado("booster-radiance", "Booster Riftbound Radiance", 24.9, { game: "riftbound", gameLabel: "Riftbound" }),
  selado("blister-reinado", "Blister Unitário - Megaevolução - Reinado Delta", 13.9),
  selado("combo-pacotes", "Combo de Pacotes de Booster - Teste", 60),
  selado("booster-vendetta", "Booster Riftbound Vendetta", 31.9, { game: "riftbound", gameLabel: "Riftbound" }),
  selado("booster-mega-dream", "Booster Mega Dream ex", 69.9),
  selado("case-teste", "Booster Case Teste", 2000),
];
const OUTROS = [selado("etb-teste", "Elite Trainer Box Teste", 400), selado("baralho-teste", "Baralho Batalha Teste", 110)];
const ESGOTADO = selado("booster-esgotado", "Booster Esgotado Teste", 5, { soldOut: true, qty: 0 });
const catalogo = (sealed, accessories = []) => ({
  singles: [], sealed, accessories, soldOut: { singles: [], sealed: [], accessories: [] },
  redirects: new Map(), games: [], navGames: [], live: false, freeShippingMinBRL: 0, freeShippingBooster: null,
  pixInSite: true, cardInSite: true,
});
// Hora de Brasília (UTC-3): 10/01 às 23h59 e 11/01 às 00h00.
const ULTIMO_MINUTO = new Date("2027-01-11T02:59:00Z");
const PRIMEIRO_FORA = new Date("2027-01-11T03:00:00Z");
const HOJE = "2026-12-27T10:00";

const html = (items) => renderToStaticMarkup(h(BoostersRow, { items })).replace(/<!-- -->/g, "");
const selados = (s) => [...new Set([...s.matchAll(/href="\/selado\/([^"/?#]+)"/g)].map((m) => m[1]))];
const slugs = (list) => list.map((s) => s.slug);

test("G1361.1 a linha usa a regra da busca: booster de 1 pacote e Blister Unitário, sem caixa", () => {
  assert.equal(SEALED_NICKNAMES.length, 1, "a regra é a mesma da busca, exportada");
  for (const name of [
    "Booster Avulso - Megaevolução - Reinado Delta",
    "Blister Unitário - Megaevolução - Reinado Delta",
    "Booster OP18",
    "booster storm emeralda",
  ]) {
    assert.equal(isSingleBooster(name), true, name);
  }
  for (const name of [
    "Booster Box One Piece OP18",
    "Booster Display Riftbound Teste",
    "Booster Case Teste",
    "Caixa de Booster - Teste",
    "Combo de Pacotes de Booster - Teste",
    "Elite Trainer Box Teste",
  ]) {
    assert.equal(isSingleBooster(name), false, name);
  }
});

test("G1361.2 até 4, do menor preço, só em estoque; empate fica na ordem do catálogo", () => {
  const row = boostersRow([ESGOTADO, ...OUTROS, ...BOOSTERS], HOJE);
  assert.deepEqual(slugs(row), ["booster-reinado", "blister-reinado", "booster-storm", "booster-radiance"]);
  const empate = [selado("b-primeiro", "Booster Primeiro", 20), selado("b-segundo", "Booster Segundo", 20), selado("b-terceiro", "Booster Terceiro", 30)];
  assert.deepEqual(slugs(boostersRow(empate, HOJE)), ["b-primeiro", "b-segundo", "b-terceiro"]);
  // O mesmo resultado que a busca "booster avulso" do menor preço, só os 4 primeiros.
  const busca = searchCatalog(catalogo([...OUTROS, ...BOOSTERS]), "booster avulso").sealed;
  assert.deepEqual(slugs(row), slugs([...busca].sort((a, b) => a.price - b.price).slice(0, 4)));
});

test("G1361.3 aparece em 10/01 às 23h59 e some em 11/01 às 00h00, na hora de Brasília", () => {
  assert.equal(storeNow(ULTIMO_MINUTO), "2027-01-10T23:59");
  assert.equal(storeNow(PRIMEIRO_FORA), "2027-01-11T00:00");
  assert.equal(showBoostersRow(storeNow(ULTIMO_MINUTO)), true);
  assert.equal(showBoostersRow(storeNow(PRIMEIRO_FORA)), false);
  assert.equal(showBoostersRow("2027-01-11"), false, "uma data sozinha é o começo do dia");
  assert.equal(showBoostersRow(HOJE), true);
  assert.equal(selados(html(boostersRow(BOOSTERS, storeNow(ULTIMO_MINUTO)))).length, 4);
  assert.equal(html(boostersRow(BOOSTERS, storeNow(PRIMEIRO_FORA))), "");
  assert.equal(html(boostersRow(BOOSTERS, "2027-02-01T12:00")), "");
});

test("G1361.4 com menos de 2 boosters em estoque a seção some; com 2 aparece", () => {
  const um = [BOOSTERS[2], ESGOTADO, ...OUTROS];
  assert.equal(boostersRow(um, HOJE).length, 1);
  assert.equal(html(boostersRow(um, HOJE)), "");
  assert.equal(html([]), "");
  const dois = [BOOSTERS[2], BOOSTERS[5], ...OUTROS];
  assert.deepEqual(selados(html(boostersRow(dois, HOJE))), ["booster-reinado", "booster-storm"]);
});

test("G1361.5 título, rótulo, link, classes da grade e foto com prioridade só nos 2 primeiros", () => {
  const s = html(boostersRow(BOOSTERS, HOJE));
  assert.match(s, />Boosters avulsos</);
  assert.match(s, />1 PACOTE · DO MENOR PREÇO</);
  assert.equal(BOOSTERS_ROW_HREF, "/buscar?q=booster+avulso&tipo=selados&ordem=menor-preco");
  assert.ok(s.includes(`href="${BOOSTERS_ROW_HREF.replaceAll("&", "&amp;")}"`), "VER TODOS leva à busca");
  assert.match(s, /VER TODOS ›/);
  // Antes da seção, o React põe no <head> o pedido das 2 fotos com prioridade (G601).
  assert.match(s.replace(/^(<link [^>]*\/>)+/, ""), /^<div class="[^"]*\bpy-6"/, "Container py-6");
  assert.ok(
    s.includes(
      'class="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 lg:gap-5 max-sm:[&amp;&gt;a:nth-of-type(n+3)]:hidden max-lg:[&amp;&gt;a:nth-of-type(n+4)]:hidden"',
    ),
    "a grade esconde o 3º a 360 e o 4º até 1023",
  );
  assert.deepEqual(selados(s), ["booster-reinado", "blister-reinado", "booster-storm", "booster-radiance"]);
  const prioridade = [...s.matchAll(/<img [^>]*fetchPriority="([a-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(prioridade, ["high", "high", "auto", "auto"]);
  // Preço do produto, sem texto fixo de preço.
  assert.match(s, /R\$\s*10,90/);
  assert.doesNotMatch(s, /última chance|desconto/i);
  // A listId das métricas é da linha.
  assert.match(le("components/home/BoostersRow.tsx"), /listId="home_boosters_avulsos"/);
});

test("G1361.6 o VER TODOS abre a busca na aba dos selados, em Menor preço, com os mesmos 4 primeiros", async () => {
  // Uma pasta que também casa "booster avulso" faz a busca ter 2 abas: só "selados" abre a aba.
  const pasta = {
    kind: "accessory", slug: "pasta-booster", sku: "pasta-booster", game: "pokemon", gameLabel: "Pokémon",
    name: "Pasta para Booster Avulso", price: 4990, qty: 3, category: "Pasta",
  };
  globalThis.__g1361Catalog = catalogo([...OUTROS, ...BOOSTERS], [pasta]);
  const params = Object.fromEntries(new URL(BOOSTERS_ROW_HREF, "https://loja.invalid").searchParams);
  assert.equal(new URL(BOOSTERS_ROW_HREF, "https://loja.invalid").pathname, "/buscar");
  const tree = await SearchPage({ searchParams: Promise.resolve(params) });
  const s = renderToStaticMarkup(tree).replace(/<!-- -->/g, "");
  const ativo = [...s.matchAll(/aria-pressed="true"[^>]*>([^<]+)</g)].map((m) => m[1]);
  assert.deepEqual(ativo, ["Menor preço"]);
  const abas = [...s.matchAll(/aria-current="page"[^>]*>([^<]+)</g)].map((m) => m[1].trim());
  assert.deepEqual(abas, ["Selados"], "a aba aberta é a dos selados");
  assert.deepEqual(selados(s).slice(0, 4), slugs(boostersRow([...OUTROS, ...BOOSTERS], HOJE)));
  assert.doesNotMatch(s, /href="\/acessorio\/pasta-booster"/, "a aba dos selados não traz a pasta");
});

test("G1361.7 na home é a 1ª seção, antes do carrossel, com o selado em estoque do catálogo", () => {
  const src = le("app/page.tsx");
  assert.match(src, /const boosters = boostersRow\(sealed\);/);
  const linha = src.indexOf("<BoostersRow items={boosters} />");
  assert.ok(linha > src.indexOf("<NextEventBar"), "depois da faixa do torneio");
  assert.ok(linha > src.indexOf("<GiftPickupLine"), "depois da linha do presente");
  assert.ok(linha < src.indexOf("<HeroCarousel"), "antes do carrossel");
  assert.ok(linha < src.indexOf("<HomeHero"), "antes do hero sem carrossel");
  assert.equal(src.split("<BoostersRow").length - 1, 1);
  assert.match(src, /export const revalidate = 60;/);
});
