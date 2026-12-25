import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1160: na página da coleção, o botão COLECOES fica logo depois do FILTROS e abre uma folha para
// trocar de coleção sem descer até "Outras coleções" no pé. Ordem do pé (mais cartas primeiro), a
// atual marcada, "{n} cartas" à direita e, com mais de 10 coleções, um campo de busca.

registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/navigation") {
      return {
        url:
          "data:text/javascript,export const useRouter=()=>({push(){},refresh(){},replace(){},prefetch(){}});" +
          "export const usePathname=()=>'/singles/pokemon';export const useSearchParams=()=>new URLSearchParams();" +
          "export function notFound(){throw new Error('notFound')};export function redirect(u){throw new Error('redirect '+u)};" +
          "export function permanentRedirect(u){throw new Error('redirect '+u)}",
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

const carta = (set, i) => {
  const number = String(i + 1).padStart(3, "0");
  const slug = `teste-${set.toLowerCase()}-${number}`;
  return {
    sku: slug, slug, game: "pokemon", gameLabel: "Pokémon", name: `Teste ${set} ${number}`, set, number,
    condition: "NM", qty: 1, askBRL: 1000, cardBRL: 1100, imageURL: `https://exemplo.test/${slug}.jpg`,
  };
};
const varias = (set, n) => Array.from({ length: n }, (_, i) => carta(set, i));
// TST com 30 cartas (2 páginas), ZZZ com 2 e YYY com 1: a ordem do pé é TST, ZZZ, YYY.
const A_VENDA = [...varias("YYY", 1), ...varias("ZZZ", 2), ...varias("TST", 30)];
process.env.STOREFRONT_API = "https://api.exemplo.test";
globalThis.fetch = async (url) =>
  String(url).endsWith("/api/storefront")
    ? new Response(JSON.stringify({ fxRate: 5, count: A_VENDA.length, items: A_VENDA, soldOut: [], kits: [], freeShippingMinBRL: 300 }), {
        headers: { "content-type": "application/json" },
      })
    : new Response("{}", { status: 404 });

const { default: SetPage } = await import("../app/singles/[jogo]/colecao/[set]/page.tsx");
const { default: SetPagePage } = await import("../app/singles/[jogo]/colecao/[set]/pagina/[n]/page.tsx");
const { default: SetSwitch, SetSheet, matchSets, SET_SEARCH_FROM } = await import("../components/singles/SetSwitch.tsx");
const { setsOf } = await import("../lib/sets.ts");
const { prerenderToNodeStream } = await import("react-dom/static");
const { createElement } = await import("react");
const { CartProvider } = await import("../lib/cart.tsx");

async function html(el) {
  const { prelude } = await prerenderToNodeStream(createElement(CartProvider, null, el));
  let out = "";
  for await (const chunk of prelude) {
    out += chunk;
  }
  // Sem os marcadores <!-- --> que o React põe entre pedaços de texto.
  return out.replace(/<!-- -->/g, "");
}

// O grupo "Filtrar e ordenar": FILTROS, COLECOES e só depois as ordens.
function botoes(page) {
  const grupo = page.match(/<div role="group" aria-label="Filtrar e ordenar"[^>]*>([\s\S]*?)<\/div>/);
  assert.ok(grupo, "a linha de filtros existe");
  return [...grupo[1].matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].map((m) => m[1].replace(/<[^>]+>/g, "").trim());
}

const sheet = (props) =>
  html(createElement(SetSheet, { game: "pokemon", query: "", onQuery() {}, onClose() {}, ...props }));
const conjunto = (n) =>
  Array.from({ length: n }, (_, i) => ({
    code: `S${String(i).padStart(2, "0")}`,
    slug: `s${String(i).padStart(2, "0")}`,
    label: `S${String(i).padStart(2, "0")}`,
    count: n - i,
    minPrice: 100,
  }));

test("G1160: COLECOES logo depois do FILTROS, na página da coleção e nas páginas seguintes", async () => {
  const primeira = await html(await SetPage({ params: Promise.resolve({ jogo: "pokemon", set: "zzz" }) }));
  const lista = botoes(primeira);
  assert.match(lista[0], /^FILTROS/);
  assert.equal(lista[1], "COLECOES");
  assert.match(primeira, /<button[^>]*aria-haspopup="dialog"[^>]*aria-expanded="false"[^>]*>COLECOES/);
  // Fechada: a folha só existe depois do toque.
  assert.doesNotMatch(primeira, /Trocar coleção/);

  const segunda = await html(await SetPagePage({ params: Promise.resolve({ jogo: "pokemon", set: "tst", n: "2" }) }));
  assert.equal(botoes(segunda)[1], "COLECOES");
});

test("G1160: a folha lista as coleções na ordem do pé, com a atual marcada", async () => {
  const sets = setsOf(A_VENDA, "pokemon");
  assert.deepEqual(sets.map((s) => s.code), ["TST", "ZZZ", "YYY"]);
  const out = await sheet({ current: "ZZZ", sets });
  assert.match(out, /<h2[^>]*>Trocar coleção<\/h2>/);
  assert.match(out, /Você está em ZZZ/);
  const linhas = [...out.matchAll(/<a([^>]*)><span>([^<]+)<\/span><span[^>]*>([^<]+)<\/span><\/a>/g)].map((m) => ({
    attrs: m[1],
    nome: m[2],
    cartas: m[3],
  }));
  assert.deepEqual(linhas.map((l) => l.nome), ["TST", "ZZZ", "YYY"]);
  assert.deepEqual(linhas.map((l) => l.cartas), ["30 cartas", "2 cartas", "1 carta"]);
  assert.deepEqual(linhas.map((l) => /href="([^"]+)"/.exec(l.attrs)[1]), [
    "/singles/pokemon/colecao/tst",
    "/singles/pokemon/colecao/zzz",
    "/singles/pokemon/colecao/yyy",
  ]);
  assert.deepEqual(linhas.map((l) => /aria-current="page"/.test(l.attrs)), [false, true, false]);
  assert.match(linhas[1].attrs, /text-brand/);
  // Com 3 coleções, sem campo de busca.
  assert.doesNotMatch(out, /Buscar coleção/);
});

test("G1160: busca só com mais de 10 coleções, sem acento nem caixa", async () => {
  assert.equal(SET_SEARCH_FROM, 10);
  assert.doesNotMatch(await sheet({ current: "S00", sets: conjunto(10) }), /Buscar coleção/);
  assert.match(await sheet({ current: "S00", sets: conjunto(11) }), /<input[^>]*type="search"[^>]*aria-label="Buscar coleção"/);

  const sets = [
    { code: "OP10", slug: "op10", label: "OP10 Royal Blood", count: 9, minPrice: 100 },
    { code: "EB02", slug: "eb02", label: "EB02 Anime 25th Coração", count: 3, minPrice: 100 },
  ];
  assert.deepEqual(matchSets(sets, "").map((s) => s.code), ["OP10", "EB02"]);
  assert.deepEqual(matchSets(sets, "  ROYAL ").map((s) => s.code), ["OP10"]);
  assert.deepEqual(matchSets(sets, "coracao").map((s) => s.code), ["EB02"]);
  assert.deepEqual(matchSets(sets, "eb0").map((s) => s.code), ["EB02"]);
  const nada = await sheet({ current: "OP10", sets: [...sets, ...conjunto(10)], query: "xyzw" });
  assert.match(nada, /Nenhuma coleção com esse nome/);
});

test("G1160: com uma coleção só, não há botão", async () => {
  const sets = setsOf(A_VENDA.filter((c) => c.set === "TST"), "pokemon");
  assert.equal(await html(createElement(SetSwitch, { game: "pokemon", current: "TST", sets })), "");
});
