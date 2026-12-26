import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1159: na página da carta, "Mais cartas de {coleção}" vem antes de "Mais cartas de {personagem}"
// (Outras versões continua primeiro), e o VER OUTRAS CARTAS da esgotada leva à primeira grade que
// aparece: a da coleção, se houver; senão, a do personagem. Página renderizada com catálogo inventado.

registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/navigation") {
      return {
        url:
          "data:text/javascript,export const useRouter=()=>({push(){},refresh(){},replace(){},prefetch(){}});" +
          "export const usePathname=()=>'/carta/teste';export const useSearchParams=()=>new URLSearchParams();" +
          "export function notFound(){throw new Error('notFound')};export function permanentRedirect(u){throw new Error('redirect '+u)}",
        shortCircuit: true,
      };
    }
    if (spec === "next/image") {
      return { url: "data:text/javascript,export default function Image(){return null}", shortCircuit: true };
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

const carta = (slug, name, set, number, extra = {}) => ({
  sku: slug, slug, game: "pokemon", gameLabel: "Pokémon", name, set, number,
  condition: "NM", qty: 1, askBRL: 1000, cardBRL: 1100, imageURL: `https://exemplo.test/${slug}.jpg`, ...extra,
});
// TST: Pikachu 010 (NM e LP, versões uma da outra) e Raichu 002. ZZZ: Pikachu 050, do mesmo
// personagem em outra coleção. YYY: só a esgotada. WWW: esgotada sem grade nenhuma.
const A_VENDA = [
  carta("pikachu-tst-010-nm", "Pikachu Teste", "TST", "010"),
  carta("pikachu-tst-010-lp", "Pikachu Teste", "TST", "010", { condition: "LP" }),
  carta("raichu-tst-002", "Raichu Teste", "TST", "002"),
  carta("pikachu-zzz-050", "Pikachu Teste", "ZZZ", "050"),
];
const ESGOTADAS = [
  carta("pikachu-tst-001", "Pikachu Teste", "TST", "001", { qty: 0 }),
  carta("pikachu-yyy-077", "Pikachu Teste", "YYY", "077", { qty: 0 }),
  carta("eevee-www-099", "Eevee Teste", "WWW", "099", { qty: 0 }),
];
process.env.STOREFRONT_API = "https://api.exemplo.test";
globalThis.fetch = async (url) =>
  String(url).endsWith("/api/storefront")
    ? new Response(JSON.stringify({ fxRate: 5, count: A_VENDA.length, items: A_VENDA, soldOut: ESGOTADAS, kits: [], freeShippingMinBRL: 300 }), {
        headers: { "content-type": "application/json" },
      })
    : new Response("{}", { status: 404 });

const { default: CartaPage } = await import("../app/carta/[slug]/page.tsx");
const { prerenderToNodeStream } = await import("react-dom/static");
const { createElement } = await import("react");
const { CartProvider } = await import("../lib/cart.tsx");

async function pagina(slug) {
  const el = await CartaPage({ params: Promise.resolve({ slug }) });
  const { prelude } = await prerenderToNodeStream(createElement(CartProvider, null, el));
  let html = "";
  for await (const chunk of prelude) {
    html += chunk;
  }
  return html;
}
const posicao = (html, trecho) => {
  const i = html.indexOf(trecho);
  assert.ok(i >= 0, `falta ${trecho}`);
  return i;
};
const botao = (html) => html.match(/<a[^>]*href="([^"]+)"[^>]*>VER OUTRAS CARTAS</)?.[1];

test("G1159: Outras versões, depois a coleção, depois o personagem", async () => {
  const html = await pagina("pikachu-tst-010-nm");
  const versoes = posicao(html, "Outras versões de Pikachu Teste 010");
  const colecao = posicao(html, 'id="mais-cartas-da-colecao"');
  const personagem = posicao(html, 'id="mais-cartas-do-personagem"');
  assert.ok(versoes < colecao, "Outras versões vem primeiro");
  assert.ok(colecao < personagem, "a coleção vem antes do personagem");
  // Textos e ação da grade da coleção não mudam.
  assert.match(html.slice(colecao, personagem), /COLECAO TST/);
  assert.match(html.slice(colecao, personagem), /VER A COLECAO ›/);
  assert.match(html.slice(personagem), /Mais cartas de Pikachu Teste/);
});

test("G1159: a esgotada leva à grade da coleção quando ela existe, que agora vem primeiro", async () => {
  assert.equal(botao(await pagina("pikachu-tst-001")), "#mais-cartas-da-colecao");
});

test("G1159: sem carta da coleção, leva à do personagem; sem grade, à lista do jogo", async () => {
  const soPersonagem = await pagina("pikachu-yyy-077");
  assert.equal(soPersonagem.indexOf('id="mais-cartas-da-colecao"'), -1);
  assert.equal(botao(soPersonagem), "#mais-cartas-do-personagem");
  assert.equal(botao(await pagina("eevee-www-099")), "/singles/pokemon");
});
