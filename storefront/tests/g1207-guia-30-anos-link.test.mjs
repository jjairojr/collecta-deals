import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

// G1207 (E483): o ChatGPT cita o booster 30 anos com link para o guia /guia/pokemon-30-anos-produtos.
// No alto do guia, logo abaixo da resposta, um link para /selado/pokemon-30th-booster-jp com o Pix
// lido do produto, nunca escrito à mão. Sem estoque, o link some. Preço e link do Lote A não mudam.
const REACT = import.meta.resolve("react");
const faz = (fonte) => ({ url: `data:text/javascript,${encodeURIComponent(fonte)}`, shortCircuit: true });
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/navigation") {
      return faz("export const notFound = () => { throw new Error('404'); };");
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

process.env.STOREFRONT_API = "https://teste.invalid";
process.env.STOREFRONT_TOKEN = "teste";
const base = JSON.parse(readFileSync(new URL("./catalogo-168a.json", import.meta.url), "utf8"));
let catalogo = base;
globalThis.fetch = async (url) =>
  new URL(String(url)).pathname === "/api/storefront"
    ? new Response(JSON.stringify(catalogo), { headers: { "content-type": "application/json" } })
    : new Response("", { status: 404 });

const { default: GuiaPage } = await import("../app/guia/[slug]/page.tsx");
const { loadCatalog } = await import("../lib/catalog.ts");
const { brl } = await import("../lib/format.ts");
const params = (slug) => ({ params: Promise.resolve({ slug }) });
const SLUG = "pokemon-30-anos-produtos";
const PRODUTO = "pokemon-30th-booster-jp";

async function pagina() {
  return renderToStaticMarkup(await GuiaPage(params(SLUG)));
}
// O trecho entre a resposta do alto e a primeira seção do guia.
function alto(html) {
  const ini = html.indexOf("Pokémon completou 30 anos");
  const fim = html.indexOf("O que existe na linha");
  assert.ok(ini > 0 && fim > ini, "a resposta e a 1ª seção estão na página");
  return html.slice(ini, fim);
}

test("G1207: o alto do guia leva ao booster 30 anos com o Pix do catálogo", async () => {
  catalogo = base;
  const { sealed } = await loadCatalog();
  const jp = sealed.find((p) => p.slug === PRODUTO);
  assert.ok(jp, "o booster está no catálogo de teste");
  const topo = alto(await pagina());
  assert.match(topo, new RegExp(`<a href="/selado/${PRODUTO}"`));
  assert.ok(topo.includes(`${brl(jp.price)} no Pix`), topo);
});

test("G1207: o preço do link muda com o catálogo (não é texto fixo)", async () => {
  catalogo = {
    ...base,
    items: base.items.map((it) => (it.slug === PRODUTO ? { ...it, askBRL: 49.9, cardBRL: 54.89 } : it)),
  };
  const topo = alto(await pagina());
  assert.ok(topo.includes(`${brl(4990)} no Pix`), topo);
  catalogo = base;
});

test("G1207: sem estoque, o link do alto some e a página abre", async () => {
  catalogo = { ...base, items: base.items.filter((it) => it.slug !== PRODUTO) };
  const html = await pagina();
  assert.doesNotMatch(alto(html), /href="\/selado\/pokemon-30th-booster-jp"/);
  assert.ok(html.includes("Produtos de 30 anos em estoque"), "a prateleira continua");
  catalogo = base;
});

test("G1207: só este guia ganha o link, e o preço não fica escrito no código", () => {
  const guias = readFileSync(new URL("../lib/guides.ts", import.meta.url), "utf8");
  assert.equal(guias.match(/topProduct: \{/g)?.length, 1);
  const linha = guias.split("\n").find((l) => l.includes("topProduct: {"));
  assert.match(linha, /slug: "pokemon-30th-booster-jp"/);
  assert.doesNotMatch(linha, /R\$|\d+,\d{2}/);
});

test("G1207: com 0 unidades no cadastro, o link do alto também some", async () => {
  catalogo = { ...base, items: base.items.map((it) => (it.slug === PRODUTO ? { ...it, qty: 0 } : it)) };
  assert.doesNotMatch(alto(await pagina()), /href="\/selado\/pokemon-30th-booster-jp"/);
  catalogo = base;
});
