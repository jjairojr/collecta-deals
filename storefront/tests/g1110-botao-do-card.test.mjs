import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1110: no card da lista, o botão de pôr no carrinho tem nome próprio para o leitor de tela.
// Um par Foil e normal com o mesmo nome no cadastro, como o Cavendish OP10-045 no ar, precisa
// ter nomes diferentes nos 3 estados do botão: adicionar, já no carrinho e esgotou.
// Catálogo inventado, em cima do catalogo-168a.
const faz = (fonte) => ({ url: `data:text/javascript,${encodeURIComponent(fonte)}`, shortCircuit: true });
const ESTADO_INICIAL = 'useState<"idle" | "checking" | "gone">("idle")';
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/link") {
      return faz(`import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
        export default ({ href, children, prefetch, ...p }) => createElement("a", { href, ...p }, children);`);
    }
    if (spec === "next/image") {
      return faz(`import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
        export default ({ src, alt }) => createElement("img", { src, alt });`);
    }
    if (spec === "next/navigation") {
      return faz(`export const useRouter = () => ({ replace() {}, push() {} });
        export const useSearchParams = () => new URLSearchParams(""); export const usePathname = () => "/singles";`);
    }
    if (spec === "@/lib/cart") {
      return faz(`const n = () => {}; export const useCart = () => ({ lines: globalThis.__linhas ?? [], soldOut: [],
        count: 0, total: 0, lastAdded: null, add: n, ensure: n, setQty: n, remove: n, clear: n, settle: n, reprice: n, cap: n });`);
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (!url.endsWith(".tsx")) {
      return next(url, ctx);
    }
    let fonte = readFileSync(fileURLToPath(url), "utf8");
    if (url.endsWith("/components/SingleCard.tsx")) {
      // O "esgotou" só aparece depois do clique; aqui o teste escolhe o estado de partida.
      assert.equal(fonte.split(ESTADO_INICIAL).length, 2, "estado do botão no SingleCard");
      fonte = fonte.replace(ESTADO_INICIAL, 'useState<"idle" | "checking" | "gone">(globalThis.__estado ?? "idle")');
    }
    const { outputText } = ts.transpileModule(fonte, {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const base = JSON.parse(readFileSync(new URL("./catalogo-168a.json", import.meta.url), "utf8"));
const carta = (slug, extra) => ({
  sku: `single|teste|${slug}`, slug, game: "onepiece", gameLabel: "One Piece", qty: 2, askBRL: 20, askUSD: 4,
  cardBRL: 22, condition: "NM", addedAt: "2026-12-20T10:00:00Z", name: "Capitão Teste (045)", number: "OP99-045",
  set: "OP99", ...extra,
});
const FOIL = "teste-capitao-045-op99-045-foil-nm";
const NORMAL = "teste-capitao-045-op99-045-nm";
const catalogo = { ...base, items: [...base.items, carta(FOIL, { variant: "Foil" }), carta(NORMAL, {})] };
process.env.STOREFRONT_API = "https://teste.invalid";
process.env.STOREFRONT_TOKEN = "teste";
globalThis.fetch = async (url) =>
  new URL(String(url)).pathname === "/api/storefront"
    ? new Response(JSON.stringify(catalogo), { headers: { "content-type": "application/json" } })
    : new Response("", { status: 404 });

const { createElement: h } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { loadCatalog } = await import("../lib/catalog.ts");
const { cardProductName } = await import("../lib/card-name.ts");
const { default: SingleCard } = await import("../components/SingleCard.tsx");
const cat = await loadCatalog();
const por = (slug) => {
  const s = cat.singles.find((p) => p.slug === slug);
  assert.ok(s, `carta ${slug} no catálogo`);
  return s;
};
const foil = por(FOIL);
const normal = por(NORMAL);

// O nome do botão, lido do HTML que o card monta.
const nomeDoBotao = (item, { estado = "idle", noCarrinho = 0 } = {}) => {
  globalThis.__estado = estado;
  globalThis.__linhas = noCarrinho ? [{ sku: item.sku, qty: noCarrinho }] : [];
  try {
    const html = renderToStaticMarkup(h(SingleCard, { item, showLanguage: true }));
    const nomes = [...html.matchAll(/<button [^>]*aria-label="([^"]*)"/g)].map((m) => m[1]);
    assert.equal(nomes.length, 1, "um botão no card");
    return nomes[0];
  } finally {
    delete globalThis.__estado;
    delete globalThis.__linhas;
  }
};

test("G1110: o par Foil e normal tem o mesmo nome no cadastro", () => {
  assert.equal(foil.name, normal.name);
  assert.equal(cardProductName(foil), "Capitão Teste OP99-045 Foil – Carta One Piece");
  assert.equal(cardProductName(normal), "Capitão Teste OP99-045 – Carta One Piece");
});

test("G1110: o botão de adicionar tem nomes diferentes no Foil e no normal", () => {
  assert.equal(nomeDoBotao(foil), "Adicionar Capitão Teste OP99-045 Foil – Carta One Piece ao carrinho");
  assert.equal(nomeDoBotao(normal), "Adicionar Capitão Teste OP99-045 – Carta One Piece ao carrinho");
});

test("G1110: com a carta no carrinho, o nome do botão também separa o Foil", () => {
  assert.equal(
    nomeDoBotao(foil, { noCarrinho: 2 }),
    "Capitão Teste OP99-045 Foil – Carta One Piece: 2 no carrinho. Ver o carrinho",
  );
  assert.equal(nomeDoBotao(normal, { noCarrinho: 1 }), "Capitão Teste OP99-045 – Carta One Piece: 1 no carrinho. Ver o carrinho");
});

test("G1110: quando esgota no clique, o nome do botão também separa o Foil", () => {
  assert.equal(nomeDoBotao(foil, { estado: "gone" }), "Capitão Teste OP99-045 Foil – Carta One Piece esgotou");
  assert.equal(nomeDoBotao(normal, { estado: "gone" }), "Capitão Teste OP99-045 – Carta One Piece esgotou");
});

test("G1110: nos 3 estados, os nomes do Foil e do normal nunca se repetem", () => {
  const casos = [{}, { noCarrinho: 1 }, { estado: "gone" }];
  for (const caso of casos) {
    assert.notEqual(nomeDoBotao(foil, caso), nomeDoBotao(normal, caso), JSON.stringify(caso));
  }
});
