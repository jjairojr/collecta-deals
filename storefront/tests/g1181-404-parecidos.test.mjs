import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1181 (11ª volta da Designer, V11-1 e V11-2): a 404 de produto usa as palavras do endereço
// (VER PARECIDOS e a busca preenchida); a 404 de coleção leva às cartas do jogo e tem o título
// da 404. Exemplos da linha do teste em design.md: /carta/charizard-ex-sv99-999 e
// /selado/30th-booster-jp-x. O /selado/30th-booster-jp não entra: com a #640 ele dá 301.
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/navigation") {
      return {
        url:
          "data:text/javascript,export const useRouter=()=>({push(){},refresh(){},replace(){}});" +
          "export const usePathname=()=>globalThis.__g1181Path;export const useSearchParams=()=>new URLSearchParams();" +
          "export const notFound=()=>{throw new Error('notFound')};export const permanentRedirect=()=>{throw new Error('redirect')};" +
          "export const redirect=()=>{throw new Error('redirect')};",
        shortCircuit: true,
      };
    }
    if (spec === "next/image") {
      return {
        url: `data:text/javascript,${encodeURIComponent('export default function Image(p) { return globalThis.__g1181h("img", { src: p.src, alt: p.alt, className: p.className }); }')}`,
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
const catalogo = JSON.parse(readFileSync(new URL("./catalogo-168a.json", import.meta.url), "utf8"));
globalThis.fetch = async (url) => {
  const u = new URL(String(url));
  if (u.pathname === "/api/storefront") {
    return new Response(JSON.stringify(catalogo), { headers: { "content-type": "application/json" } });
  }
  return new Response("", { status: 404 });
};

const { default: NotFound } = await import("../app/not-found.tsx");
const colecao = await import("../app/singles/[jogo]/colecao/[set]/page.tsx");
const { createElement } = await import("react");
globalThis.__g1181h = createElement;
const { renderToStaticMarkup } = await import("react-dom/server");

const PRODUTO = "Esse produto saiu do site ou mudou de endereço. Veja os parecidos que temos agora.";
const COLECAO = "Essa coleção não está mais no site. Veja as cartas que temos agora.";
const GENERICO = "O link está errado ou o produto saiu do site. Busque de novo ou escolha por onde continuar.";

function tela(path) {
  globalThis.__g1181Path = path;
  return renderToStaticMarkup(createElement(NotFound)).replaceAll("&amp;", "&");
}
const links = (html) => [...html.matchAll(/<a [^>]*href="([^"]*)"[^>]*>([^<]*)</g)].map((m) => [m[2].trim(), m[1]]);
const caixa = (html) => html.match(/<input[^>]*name="q"[^>]*>/)?.[0] ?? "";

test("G1181.1: /carta/charizard-ex-sv99-999 leva a /buscar?q=charizard%20ex, sem sv99 nem 999", () => {
  const html = tela("/carta/charizard-ex-sv99-999");
  const botao = links(html).find(([t]) => t === "VER PARECIDOS");
  assert.ok(botao, "falta VER PARECIDOS");
  assert.equal(new URL(botao[1], "https://x.invalid").searchParams.get("q"), "charizard ex");
  assert.ok(/^\/buscar\?q=charizard(\+|%20)ex$/.test(botao[1]), botao[1]);
  assert.ok(caixa(html).includes('value="charizard ex"'), caixa(html));
  assert.ok(html.includes(PRODUTO) && !html.includes(GENERICO));
  // O botão novo vem antes da busca, e SELADOS, SINGLES, ACESSORIOS e o WhatsApp ficam.
  assert.ok(html.indexOf("VER PARECIDOS") < html.indexOf('name="q"'));
  for (const t of ["SELADOS", "SINGLES", "ACESSORIOS", "CHAMAR NO WHATSAPP"]) {
    assert.ok(html.includes(t), t);
  }
});

test("G1181.2: selado que segue 404 depois da #640 (/selado/30th-booster-jp-x) busca as palavras do endereço", () => {
  const html = tela("/selado/30th-booster-jp-x");
  const botao = links(html).find(([t]) => t === "VER PARECIDOS");
  assert.ok(botao, "falta VER PARECIDOS");
  // Fora de /carta, palavra com algarismo fica ("30th" é o nome do produto). G1186: a letra solta
  // "x" sai, porque a busca exige todas as palavras e "30th booster jp x" dava "Não achamos".
  assert.equal(new URL(botao[1], "https://x.invalid").searchParams.get("q"), "30th booster jp");
  assert.ok(caixa(html).includes('value="30th booster jp"'));
  assert.ok(html.includes(PRODUTO));
});

test("G1181.3: acessório também, e no máximo 6 palavras", () => {
  const html = tela("/acessorio/sleeve-dragon-shield-matte-preto-100-unidades-extra");
  const botao = links(html).find(([t]) => t === "VER PARECIDOS");
  assert.equal(new URL(botao[1], "https://x.invalid").searchParams.get("q"), "sleeve dragon shield matte preto 100");
});

test("G1181.4: coleção que não existe troca SELADOS e SINGLES pelo botão do jogo", () => {
  for (const [jogo, rotulo] of [
    ["pokemon", "VER CARTAS POKEMON"],
    ["onepiece", "VER CARTAS ONE PIECE"],
    ["riftbound", "VER CARTAS RIFTBOUND"],
  ]) {
    const html = tela(`/singles/${jogo}/colecao/sv99`);
    const l = links(html);
    assert.deepEqual(l.find(([t]) => t === rotulo), [rotulo, `/singles/${jogo}`], jogo);
    assert.ok(!l.some(([t]) => t === "SELADOS" || t === "SINGLES" || t === "VER PARECIDOS"), jogo);
    assert.ok(html.includes("ACESSORIOS") && html.includes("CHAMAR NO WHATSAPP"), jogo);
    assert.ok(html.includes(COLECAO), jogo);
    assert.ok(!caixa(html).includes("value=\"s"), "a busca da coleção fica vazia");
  }
});

test("G1181.5: /sobre e outros endereços ficam com a tela de hoje, sem o botão", () => {
  for (const p of ["/sobre", "/xyz", "/singles/lorcana/colecao/x", "/carta/123-456", null]) {
    const html = tela(p);
    assert.ok(!html.includes("VER PARECIDOS") && !html.includes("VER CARTAS"), String(p));
    assert.ok(html.includes(GENERICO), String(p));
    assert.ok(caixa(html).includes('value=""'), String(p));
    for (const t of ["SELADOS", "SINGLES", "ACESSORIOS"]) {
      assert.ok(html.includes(t), `${p} ${t}`);
    }
  }
});

test("G1181.6: o título da aba da coleção que não existe é o da 404, não o da home", async () => {
  const meta = (params) => colecao.generateMetadata({ params: Promise.resolve(params) });
  assert.deepEqual(await meta({ jogo: "pokemon", set: "sv99-nao-existe" }), { title: "Página não encontrada" });
  assert.deepEqual(await meta({ jogo: "jogo-nao-existe", set: "x" }), { title: "Página não encontrada" });
});
