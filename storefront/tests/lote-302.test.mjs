import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Lote 302. G1004: a busca que acha só esgotado mostra antes o que está em estoque com uma
// parte do termo (Designer, design.md "Lote 302"). G1005: o corretor acha nome curto
// ("nammi" vira Nami). A página é desenhada de verdade; o catálogo vem daqui.
const faz = (fonte) => ({ url: `data:text/javascript,${encodeURIComponent(fonte)}`, shortCircuit: true });
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "@/lib/catalog") {
      return faz("export const loadCatalog = async () => globalThis.catalogo302;");
    }
    if (spec === "next/navigation") {
      return faz(
        "export const useRouter=()=>({push(){},refresh(){},replace(){}});" +
          "export const usePathname=()=>'/buscar';export const useSearchParams=()=>new URLSearchParams();",
      );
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
const { CartProvider } = await import("../lib/cart.tsx");
const { createElement } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");

const raw = JSON.parse(readFileSync(new URL("./busca-catalogo.json", import.meta.url), "utf8"));
// Itens de teste, com preço de teste.
const S = (o) => ({ kind: "single", language: "", condition: "NM", price: 10, qty: 1, set: "", ...o });
const SE = (o) => ({ kind: "sealed", set: "", price: 10, qty: 1, ...o });
const NAMI = [1, 2, 3, 4].map((i) =>
  S({ slug: `t-nami-${i}`, game: "onepiece", name: `Nami (teste ${i})`, set: "OP01", number: `OP01-01${i}` }),
);
const PIKACHU = [1, 2, 3, 4].map((i) => S({ slug: `t-pikachu-${i}`, game: "pokemon", name: "Pikachu", set: "SV1", number: `0${i}0` }));
const SABO = S({ slug: "t-sabo", game: "onepiece", name: "Sabo", set: "OP04", number: "OP04-083" });
const CATALOG = {
  singles: [...raw.singles.map(S), ...NAMI, ...PIKACHU, SABO],
  // Os 4 Decks Iniciais do catálogo de teste e mais 1: 5 em estoque, como no ar.
  sealed: [...raw.sealed.map(SE), SE({ slug: "t-st-32", game: "onepiece", name: "Deck Inicial - ST-32 - Teste" })],
  accessories: raw.accessories.map((s) => ({ kind: "accessory", game: "acessorios", set: "", ...s })),
  soldOut: {
    singles: [
      S({ slug: "t-pikachu-svp", game: "pokemon", name: "Pikachu", set: "SVP", number: "027", qty: 0 }),
      S({ slug: "t-gear-5", game: "onepiece", name: "Gear 5 Teste", set: "OP05", number: "OP05-119", qty: 0 }),
    ],
    sealed: [
      SE({ slug: "t-st-31", game: "onepiece", name: "Deck Inicial - ST-31 - RED Monkey.D.Luffy", qty: 0 }),
      SE({ slug: "t-lugia", game: "pokemon", name: "Lugia Box Teste", qty: 0 }),
    ],
    accessories: [],
  },
};
globalThis.catalogo302 = CATALOG;
const slugs = (list) => list.map((p) => p.slug);
const pagina = async (q) => {
  const tree = await SearchPage({ searchParams: Promise.resolve({ q }) });
  return renderToStaticMarkup(createElement(CartProvider, null, tree))
    .replace(/<!-- -->/g, "")
    .replace(/&quot;/g, '"');
};
const texto = (html) => html.replace(/<[^>]+>/g, "");

test("starter deck luffy: os 5 Decks Iniciais em estoque antes do ST-31 esgotado", async () => {
  const r = searchCatalog(CATALOG, "starter deck luffy");
  assert.equal(r.total, 0);
  assert.deepEqual(slugs(r.soldOut), ["t-st-31"]);
  assert.equal(r.inStock.part, "starter deck");
  assert.equal(r.inStock.items.length, 5);
  assert.deepEqual(r.inStock.kinds, ["sealed"]);

  const html = await pagina("starter deck luffy");
  const t = texto(html);
  assert.ok(t.includes("Esgotado agora. Em estoque com “starter deck”: 5 produtos."), t);
  assert.ok(html.includes('<a class="text-brand-soft underline underline-offset-2" href="/buscar?q=starter+deck">starter deck</a>'));
  // 4 no grid e o botão para a parte, não para o termo inteiro.
  assert.match(html, /<a[^>]*href="\/buscar\?q=starter\+deck"[^>]*>VER OS 5 SELADOS<\/a>/);
  assert.doesNotMatch(html, /href="\/buscar\?q=starter\+deck\+luffy"/);
  // O estoque vem antes do esgotado, e o "Em estoque agora" não aparece.
  const stock = t.indexOf("VER OS 5 SELADOS");
  const gone = t.indexOf("Esgotado", t.indexOf("produtos.") + 1);
  assert.ok(stock > 0 && gone > stock, t);
  assert.ok(t.indexOf("Temos a página, mas está esgotado agora.") > gone, t);
  assert.ok(t.indexOf("ST-31") > gone, t);
  assert.doesNotMatch(t, /Em estoque agora/);
  assert.match(html, /<section class="mt-11"><h2[^>]*>Esgotado<\/h2><p class="text-base text-muted">Temos a página/);
});

test("pikachu promo: as Pikachu em estoque, depois a SVP 027", async () => {
  const r = searchCatalog(CATALOG, "pikachu promo");
  assert.deepEqual(slugs(r.soldOut), ["t-pikachu-svp"]);
  assert.equal(r.inStock.part, "pikachu");
  assert.equal(r.inStock.items.length, 5);
  const t = texto(await pagina("pikachu promo"));
  assert.ok(t.includes("Esgotado agora. Em estoque com “pikachu”: 5 produtos."), t);
  assert.ok(t.includes("VER AS 5 CARTAS"), t);
  assert.ok(t.indexOf("VER AS 5 CARTAS") < t.indexOf("Temos a página"), t);
});

test("só esgotado, sem parte em estoque: a tela de hoje, com o Em estoque agora", async () => {
  for (const q of ["lugia", "gear 5"]) {
    const r = searchCatalog(CATALOG, q);
    assert.equal(r.soldOut.length, 1, q);
    // O "5" de "gear 5" não vira parte (lote 296).
    assert.equal(r.inStock, undefined, q);
    const t = texto(await pagina(q));
    assert.ok(t.includes("Temos a página, mas está esgotado agora."), t);
    assert.doesNotMatch(t, /Esgotado agora\. Em estoque com/);
    assert.match(t, /Em estoque agora/);
  }
});

test("com um só tipo ou mais de um, o botão diz o que leva", async () => {
  // Só 4: sem botão.
  const four = { ...CATALOG, singles: CATALOG.singles.filter((s) => s.slug !== "t-pikachu-4") };
  globalThis.catalogo302 = four;
  try {
    const t = texto(await pagina("pikachu promo"));
    assert.ok(t.includes("Em estoque com “pikachu”: 4 produtos."), t);
    assert.doesNotMatch(t, /VER AS/);
    // Tipos misturados: "VER OS {n} PRODUTOS".
    const mixed = {
      ...CATALOG,
      sealed: [...CATALOG.sealed, ...[1, 2].map((i) => SE({ slug: `t-pika-box-${i}`, game: "pokemon", name: `Pikachu Box ${i}` }))],
    };
    globalThis.catalogo302 = mixed;
    const m = texto(await pagina("pikachu promo"));
    assert.ok(m.includes("Em estoque com “pikachu”: 7 produtos."), m);
    assert.ok(m.includes("VER OS 7 PRODUTOS"), m);
  } finally {
    globalThis.catalogo302 = CATALOG;
  }
});

test("G1005: nome curto com a letra que sobrou é corrigido; palavra conhecida e letra trocada não", () => {
  const nammi = searchCatalog(CATALOG, "nammi");
  assert.equal(nammi.corrected, "nami");
  assert.deepEqual(slugs(nammi.singles), slugs(NAMI));
  assert.equal(searchCatalog(CATALOG, "acee").corrected, "ace");
  assert.equal(searchCatalog(CATALOG, "meww").corrected, "mew");
  // Já existe: não troca.
  assert.equal(searchCatalog(CATALOG, "nami").corrected, undefined);
  // Letra trocada não: "sapo" não vira Sabo.
  assert.equal(searchCatalog(CATALOG, "sapo").corrected, undefined);
  assert.equal(searchCatalog(CATALOG, "sapo").total, 0);
  // A 1ª letra fica: "xace" não vira Ace.
  assert.equal(searchCatalog(CATALOG, "xace").corrected, undefined);
  // A correção de hoje vem antes: "acea" fica com a palavra maior (Aceda), não com Ace.
  const aceda = { ...CATALOG, singles: [...CATALOG.singles, S({ slug: "t-aceda", game: "onepiece", name: "Aceda Teste", set: "OP09", number: "OP09-001" })] };
  assert.equal(searchCatalog(aceda, "acea").corrected, "aceda");
  assert.equal(searchCatalog(CATALOG, "acea").corrected, "ace");
  // Com "exato", não corrige.
  assert.equal(searchCatalog(CATALOG, "nammi", { exact: true }).total, 0);
});
