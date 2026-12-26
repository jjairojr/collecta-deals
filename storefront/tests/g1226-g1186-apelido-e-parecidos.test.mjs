import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1226 (Explorer 26/12): /singles/pokemon/colecao/151 dava 307 para a lista geral de cartas.
// Causa: lib/legacy-sold.json tem uma carta esgotada antiga (Wartortle 171/165) gravada com set
// "151", e a conta das esgotadas (G258, soldOutSetTarget) mandava para /singles/pokemon. Agora
// "151" e "sv3pt5" são apelidos da coleção MEW, com redirecionamento permanente.
//
// G1186 (Explorer 26/12, jornada no celular): /carta/pokemon-n-s-zekrom-031-031-foil-nm (feed do
// Google de 13/12) mudou de slug e VER PARECIDOS dava "Não achamos". Agora o endereço antigo leva
// à carta (lib/legacy-slugs.json, como na G946), e as palavras do endereço da 404 deixam de fora
// o que zera a busca: o jogo, o estado da carta, "foil" e letra solta; "n s" volta a ser "ns".
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/navigation") {
      return {
        url:
          "data:text/javascript,export const useRouter=()=>({push(){},refresh(){},replace(){}});" +
          "export const usePathname=()=>'/';export const useSearchParams=()=>new URLSearchParams();" +
          "export const notFound=()=>{throw new Error('notFound')};" +
          "export const permanentRedirect=(p)=>{throw new Error('permanente:'+p)};" +
          "export const redirect=(p)=>{throw new Error('temporario:'+p)};",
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

const ZEKROM_ANTIGO = "pokemon-n-s-zekrom-031-031-foil-nm";
const ZEKROM = "pokemon-n-s-zekrom-pokemon-center-exclusive-031-031-foil-nm";

const carta = (slug, name, set, number, mais = {}) => ({
  sku: `single|pokemon|${name.toLowerCase()}|${number}|foil|nm`,
  game: "pokemon",
  gameLabel: "Pokémon",
  slug,
  name,
  number,
  set,
  variant: "Foil",
  condition: "NM",
  qty: 1,
  askBRL: 100,
  imageURL: `/uploads/${slug}.webp`,
  addedAt: "2026-12-01",
  ...mais,
});
const ZEKROM_ITEM = carta(ZEKROM, "N's Zekrom (#031)", "MEP", "031");
const MEW_ITEM = carta("pokemon-mew-ex-151-teste-nm", "Mew ex", "MEW", "151");

let dados = { items: [ZEKROM_ITEM, MEW_ITEM], soldOut: [] };
process.env.STOREFRONT_API = "https://api-teste.exemplo.invalid";
process.env.STOREFRONT_TOKEN = "teste";
globalThis.fetch = async (url) => {
  const u = new URL(String(url));
  if (u.pathname === "/api/storefront") {
    return Response.json(dados);
  }
  return new Response("", { status: 404 });
};

const { setAliasPath } = await import("../lib/sets.ts");
const { deadLinkFor } = await import("../lib/dead-link.ts");
const { loadCatalog, loadSingleDetail } = await import("../lib/catalog.ts");
const { searchCatalog } = await import("../lib/search.ts");
const colecao = await import("../app/singles/[jogo]/colecao/[set]/page.tsx");
const pagina = await import("../app/singles/[jogo]/colecao/[set]/pagina/[n]/page.tsx");

async function destino(render) {
  try {
    await render();
  } catch (err) {
    return err.message;
  }
  return "sem redirecionamento";
}

test("G1226: a causa do 307 é a carta esgotada antiga com set \"151\" em legacy-sold.json", () => {
  const legado = JSON.parse(readFileSync(new URL("../lib/legacy-sold.json", import.meta.url), "utf8"));
  const com151 = legado.filter((it) => it.game === "pokemon" && String(it.set).trim() === "151");
  assert.ok(com151.length > 0, "sem carta com set 151: a causa mudou");
});

test("G1226: \"151\" e \"sv3pt5\" (qualquer caixa) são a coleção MEW; o resto não é apelido", () => {
  assert.equal(setAliasPath("pokemon", "151"), "/singles/pokemon/colecao/mew");
  assert.equal(setAliasPath("pokemon", "sv3pt5"), "/singles/pokemon/colecao/mew");
  assert.equal(setAliasPath("pokemon", "SV3PT5"), "/singles/pokemon/colecao/mew");
  assert.equal(setAliasPath("pokemon", "mew"), null);
  assert.equal(setAliasPath("pokemon", "op01"), null);
  assert.equal(setAliasPath("onepiece", "151"), null);
});

test("G1226: /singles/pokemon/colecao/151 dá redirecionamento permanente para /mew, não 307 para a lista", async () => {
  const params = (set) => ({ params: Promise.resolve({ jogo: "pokemon", set }) });
  assert.equal(await destino(() => colecao.default(params("151"))), "permanente:/singles/pokemon/colecao/mew");
  assert.equal(await destino(() => colecao.default(params("sv3pt5"))), "permanente:/singles/pokemon/colecao/mew");
  // Coleção só de esgotadas, sem apelido, segue como a G258: 307 para a lista do jogo.
  dados = { items: [ZEKROM_ITEM, MEW_ITEM], soldOut: [carta("pokemon-teste-esgotada-1-nm", "Teste", "XYZ", "1")] };
  assert.equal(await destino(() => colecao.default(params("xyz"))), "temporario:/singles/pokemon");
  dados = { items: [ZEKROM_ITEM, MEW_ITEM], soldOut: [] };
  // A coleção certa abre.
  assert.equal(await destino(() => colecao.default(params("mew"))), "sem redirecionamento");
});

test("G1226: /colecao/151/pagina/2 leva a /colecao/mew/pagina/2, e /pagina/1 à base da MEW", async () => {
  const params = (set, n) => ({ params: Promise.resolve({ jogo: "pokemon", set, n }) });
  assert.equal(await destino(() => pagina.default(params("151", "2"))), "permanente:/singles/pokemon/colecao/mew/pagina/2");
  assert.equal(await destino(() => pagina.default(params("151", "1"))), "permanente:/singles/pokemon/colecao/mew");
});

test("G1186: o endereço antigo do N's Zekrom leva à carta no endereço novo", async () => {
  assert.deepEqual(await loadSingleDetail(ZEKROM_ANTIGO), { redirect: `/carta/${ZEKROM}` });
  // Sem a carta no catálogo, o apelido não leva a página que não existe: segue 404.
  dados = { items: [MEW_ITEM], soldOut: [] };
  try {
    assert.equal(await loadSingleDetail(ZEKROM_ANTIGO), null);
  } finally {
    dados = { items: [ZEKROM_ITEM, MEW_ITEM], soldOut: [] };
  }
});

test("G1186: VER PARECIDOS tira o jogo, o estado, foil e letra solta, e junta \"n s\" em \"ns\"", () => {
  const termo = (path) => deadLinkFor(path)?.term ?? null;
  assert.equal(termo(`/carta/${ZEKROM_ANTIGO}`), "ns zekrom");
  assert.equal(termo("/selado/30th-booster-jp-x"), "30th booster jp");
  assert.equal(termo("/selado/pokemon-30th-booster-jp-x"), "30th booster jp");
  assert.equal(termo("/carta/onepiece-monkey-d-luffy-op01-024-sp-nm"), "monkey luffy");
  // G1181 segue igual.
  assert.equal(termo("/carta/charizard-ex-sv99-999"), "charizard ex");
  // Endereço só de ruído fica com a tela de sempre.
  assert.equal(deadLinkFor("/carta/pokemon-nm"), null);
});

test("G1186: a busca do VER PARECIDOS acha o Zekrom; a de antes dava \"Não achamos\"", async () => {
  const catalogo = await loadCatalog();
  const antes = searchCatalog(catalogo, "pokemon n s zekrom foil nm");
  assert.equal(antes.total, 0);
  const agora = searchCatalog(catalogo, deadLinkFor(`/carta/${ZEKROM_ANTIGO}`).term);
  assert.ok(agora.singles.some((s) => s.slug === ZEKROM), "o Zekrom não veio");
});
