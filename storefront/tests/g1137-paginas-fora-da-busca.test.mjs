import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1137: as páginas 2+ das listas (/pagina/N) saem do sitemap, mas seguem indexáveis, com o
// canonical nelas mesmas. A 1ª página de cada lista segue na busca e no sitemap, e toda carta
// em estoque segue no sitemap. Só dado inventado: o recorte público do lote 168a mais cartas fictícias.
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/navigation") {
      return {
        url:
          "data:text/javascript,export const useRouter=()=>({push(){},refresh(){},replace(){}});" +
          "export const usePathname=()=>'/';export const useSearchParams=()=>new URLSearchParams();" +
          "export const notFound=()=>{throw new Error('notFound')};export const permanentRedirect=()=>{throw new Error('redirect')};" +
          "export const redirect=()=>{throw new Error('redirect')};",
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

process.env.STOREFRONT_API = "https://api-teste.exemplo.invalid";
process.env.STOREFRONT_TOKEN = "teste";

const base = JSON.parse(readFileSync(new URL("./catalogo-168a.json", import.meta.url), "utf8"));
const carta = (slug, extra) => ({
  sku: `teste|g1137|${slug}`,
  slug,
  game: "onepiece",
  gameLabel: "One Piece",
  number: "OP18-900",
  name: `Carta ${slug}`,
  set: "OP18",
  condition: "NM",
  qty: 1,
  askBRL: 10,
  askUSD: 2,
  cardBRL: 11,
  addedAt: "2026-12-11T21:39:13Z",
  ...extra,
});
// 30 cartas a mais na OP18 (a coleção e o One Piece passam de 24) e 26 slabs de Pokémon.
const extras = [
  ...Array.from({ length: 30 }, (_, i) => carta(`teste-g1137-op18-${i}`, { number: `OP18-9${String(i).padStart(2, "0")}` })),
  ...Array.from({ length: 26 }, (_, i) =>
    carta(`teste-g1137-psa-${i}`, { game: "pokemon", gameLabel: "Pokémon", set: "SCR", number: `SCR-9${String(i).padStart(2, "0")}`, condition: "PSA 10" }),
  ),
];
const cheio = { ...base, items: [...base.items, ...extras] };
globalThis.fetch = async (url) => {
  const u = new URL(String(url));
  if (u.pathname === "/api/storefront") {
    return new Response(JSON.stringify(cheio), { headers: { "content-type": "application/json" } });
  }
  return new Response("", { status: 404 });
};

const { default: sitemap } = await import("../app/sitemap.ts");
const jogoN = await import("../app/singles/[jogo]/pagina/[n]/page.tsx");
const singlesN = await import("../app/singles/pagina/[n]/page.tsx");
const colecaoN = await import("../app/singles/[jogo]/colecao/[set]/pagina/[n]/page.tsx");
const graduadasN = await import("../app/graduadas/[jogo]/pagina/[n]/page.tsx");
const jogo1 = await import("../app/singles/[jogo]/page.tsx");
const singles1 = await import("../app/singles/page.tsx");
const colecao1 = await import("../app/singles/[jogo]/colecao/[set]/page.tsx");

const caminho = (url) => new URL(url).pathname;
const meta = (mod, params) => mod.generateMetadata({ params: Promise.resolve(params) });
const PAGINAS = [
  [jogoN, { jogo: "onepiece", n: "2" }, "/singles/onepiece/pagina/2"],
  [singlesN, { n: "2" }, "/singles/pagina/2"],
  [colecaoN, { jogo: "onepiece", set: "op18", n: "2" }, "/singles/onepiece/colecao/op18/pagina/2"],
  [graduadasN, { jogo: "pokemon", n: "2" }, "/graduadas/pokemon/pagina/2"],
];

test("G1137.1: o sitemap não tem nenhuma página 2+, e as listas e cartas seguem nele", async () => {
  const urls = (await sitemap()).map((u) => caminho(u.url));
  assert.deepEqual(urls.filter((p) => p.includes("/pagina/")), []);
  for (const p of ["/singles", "/singles/onepiece", "/singles/pokemon", "/singles/onepiece/colecao/op18", "/graduadas/pokemon"]) {
    assert.ok(urls.includes(p), p);
  }
  const cartas = cheio.items.filter((i) => !i.kind || i.kind === "single").map((i) => `/carta/${i.slug}`);
  assert.ok(cartas.length > 100);
  assert.deepEqual(cartas.filter((p) => !urls.includes(p)), []);
});

test("G1137.2: as páginas 2+ seguem indexáveis, sem robots novo, com o canonical delas mesmas", async () => {
  for (const [mod, params, path] of PAGINAS) {
    const m = await meta(mod, params);
    assert.equal(m.robots, undefined, path);
    assert.equal(m.alternates?.canonical, path, path);
    assert.match(String(m.title), /página 2/, path);
  }
  for (const f of [
    "../app/singles/[jogo]/pagina/[n]/page.tsx",
    "../app/singles/pagina/[n]/page.tsx",
    "../app/singles/[jogo]/colecao/[set]/pagina/[n]/page.tsx",
    "../app/graduadas/[jogo]/pagina/[n]/page.tsx",
  ]) {
    const src = readFileSync(new URL(f, import.meta.url), "utf8");
    assert.match(src, /robots: live \? undefined : \{ index: false \}/, f);
    assert.doesNotMatch(src, /LATER_PAGE_ROBOTS|follow: true/, f);
  }
  assert.doesNotMatch(readFileSync(new URL("../lib/paging.ts", import.meta.url), "utf8"), /LATER_PAGE_ROBOTS|noindex/);
});

test("G1137.3: a 1ª página das listas segue na busca, com o canonical na base", async () => {
  for (const [mod, params, path] of [
    [jogo1, { jogo: "onepiece" }, "/singles/onepiece"],
    [singles1, {}, "/singles"],
    [colecao1, { jogo: "onepiece", set: "op18" }, "/singles/onepiece/colecao/op18"],
  ]) {
    const m = mod.generateMetadata.length === 0 ? await mod.generateMetadata() : await meta(mod, params);
    assert.equal(m.robots, undefined, path);
    assert.equal(m.alternates?.canonical, path, path);
  }
});
