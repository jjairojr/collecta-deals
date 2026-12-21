import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Lote 279 (E328, E329): "até N reais" sem resultado leva ao guia e aos selados até o preço; até
// 24/12 o "Em estoque agora" abre com os boosters de presente.
const { searchCatalog } = await import("../lib/search.ts");
const { guideBySlug, guidePath } = await import("../lib/guides.ts");
const { priceCap, underPrice, inStockNow, UNDER_PRICE_SHOWN } = await import("../lib/gift-search.ts");

registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/navigation") {
      return {
        url:
          "data:text/javascript,export const useRouter=()=>({push(){},refresh(){},replace(){}});" +
          "export const usePathname=()=>'/buscar';export const useSearchParams=()=>new URLSearchParams();",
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


const sealed = (slug, name, reais, extra = {}) => ({
  kind: "sealed", game: "pokemon", set: "", language: "", qty: 3, slug, name, price: Math.round(reais * 100), ...extra,
});
// Os preços do catálogo no ar em 21/12, com o mesmo formato (centavos).
const SEALED = [
  sealed("kit-sylveon", "(CHN) Kit Colecionável - Card Display 30th Celebration - Sylveon", 289.9, { featured: true }),
  sealed("box-op18", "Booster Box One Piece OP18 The Dominance of God", 800),
  sealed("booster-30-jp", "Booster coleção de 30 Anos Japonês", 55.9, { promo: "Promoção de Natal até 24/12", wasPrice: 7490 }),
  sealed("booster-op18", "Booster One Piece OP18 The Dominance of God", 35, { game: "onepiece" }),
  sealed("quadruplo", "(PT-BR) Blister Quádruplo Megaevolução", 47.9),
  sealed("triplo", "(PT-BR) Blister Triplo Megaevolução 6", 38.9),
  sealed("unitario", "(PT-BR) Blister Unitário - Megaevolução", 14.9),
  sealed("mini-lata", "(PT-BR) Mini Lata - Celebração de 30 Anos", 90),
  sealed("desafio", "(PT-BR) Desafio Estratégico - Megaevolução", 100),
  sealed("esgotado", "(PT-BR) Blister Triplo Esgotado", 40, { qty: 0 }),
  sealed("encomenda", "(ING) Booster Encomenda", 30, { shipsFrom: "EUA" }),
];

test("o teto de preço sai de \"até N\", \"R$ N\" e \"N reais\", com ou sem acento", () => {
  const casos = {
    "ate 50": 50,
    "até 50": 50,
    "ATÉ 100 REAIS": 100,
    "até 100 reais": 100,
    "presente ate 100": 100,
    "presente até 100 reais": 100,
    "presente até R$ 150": 150,
    "R$50": 50,
    "presente 30 reais": 30,
    "presente 1 real": 1,
    "até 49,90": 49.9,
    "até R$ 1.000": 1000,
    "booster ate 60 reais": 60,
  };
  for (const [term, cap] of Object.entries(casos)) {
    assert.equal(priceCap(term), cap, term);
  }
  for (const term of ["", "50", "100", "presente", "booster 30", "charizard 199/165", "op05-050", "abacate 50", "até 0 reais", "pirate 50"]) {
    assert.equal(priceCap(term), undefined, term);
  }
});

test("até o preço: só em estoque, nada acima do teto, do mais caro ao mais barato, no máximo 8", () => {
  const ate50 = underPrice(SEALED, 50);
  assert.deepEqual(ate50.map((s) => s.slug), ["quadruplo", "triplo", "booster-op18", "unitario"]);
  const ate100 = underPrice(SEALED, 100);
  assert.deepEqual(ate100.map((s) => s.slug), ["desafio", "mini-lata", "booster-30-jp", "quadruplo", "triplo", "booster-op18", "unitario"]);
  for (const cap of [10, 14.9, 35, 50, 55.9, 100, 1000]) {
    const list = underPrice(SEALED, cap);
    assert.ok(list.length <= UNDER_PRICE_SHOWN, `${cap}`);
    assert.ok(list.every((s) => s.price <= Math.round(cap * 100) && s.qty > 0 && !s.shipsFrom), `${cap}`);
    assert.ok(list.every((s, i) => i === 0 || list[i - 1].price >= s.price), `${cap}`);
  }
  assert.equal(underPrice(SEALED, 1000).length, 8);
  assert.deepEqual(underPrice(SEALED, 10), []);
  // O mesmo produto duas vezes no catálogo aparece uma vez só.
  assert.deepEqual(underPrice([...SEALED, SEALED[3]], 35).map((s) => s.slug), ["booster-op18", "unitario"]);
});

test("\"Em estoque agora\" abre com os boosters de presente até 24/12 e volta ao de hoje no dia 25", () => {
  for (const hoje of ["2026-12-21", "2026-12-24"]) {
    assert.deepEqual(inStockNow(SEALED, 4, hoje).map((s) => s.slug), ["booster-30-jp", "booster-op18", "kit-sylveon", "box-op18"], hoje);
  }
  for (const hoje of ["2026-12-25", "2027-01-02"]) {
    assert.deepEqual(inStockNow(SEALED, 4, hoje).map((s) => s.slug), ["kit-sylveon", "box-op18", "booster-30-jp", "booster-op18"], hoje);
  }
  // Booster esgotado ou em encomenda não abre o bloco; o outro continua.
  const semJP = SEALED.map((s) => (s.slug === "booster-30-jp" ? { ...s, qty: 0 } : s));
  assert.deepEqual(inStockNow(semJP, 2, "2026-12-21").map((s) => s.slug), ["booster-op18", "kit-sylveon"]);
  // A caixa de OP18 não conta como o booster.
  const semBooster = SEALED.filter((s) => s.slug !== "booster-op18" && s.slug !== "booster-30-jp");
  assert.deepEqual(inStockNow(semBooster, 2, "2026-12-21").map((s) => s.slug), ["kit-sylveon", "box-op18"]);
});

const CATALOG = {
  sealed: SEALED,
  singles: [
    { kind: "single", game: "onepiece", set: "OP05", language: "", qty: 1, price: 4000, slug: "carta-050", name: "Nami", number: "050", condition: "NM" },
  ],
  accessories: [],
  soldOut: { singles: [], sealed: [], accessories: [] },
};
const { default: NoResults } = await import("../components/search/NoResults.tsx");
const { createElement } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { StoreDayProvider } = await import("../lib/store-day.tsx");
const { storeToday } = await import("../lib/preorder.ts");
const tela = (term) => {
  const { parts, byNumber, total } = searchCatalog(CATALOG, term);
  assert.equal(total, 0, term);
  const cap = priceCap(term);
  const list = cap === undefined ? [] : underPrice(CATALOG.sealed, cap);
  const props = { term, parts, byNumber, catalog: CATALOG, underPrice: list.length ? { cap, list } : undefined };
  // G853: o layout passa o dia da loja; aqui o resultado é desenhado sem ele.
  return renderToStaticMarkup(createElement(StoreDayProvider, { today: storeToday() }, createElement(NoResults, props))).replace(/<!-- -->/g, "");
};
const GUIA = guidePath(guideBySlug("presente-pokemon"));

test("\"até 50 reais\" sem resultado mostra o guia e os selados até R$ 50, sem a carta 050", () => {
  for (const term of ["ate 50 reais", "até 50", "presente ate 50"]) {
    const html = tela(term);
    assert.match(html, new RegExp(`<a [^>]*href="${GUIA}"[^>]*>VER O GUIA DE PRESENTES</a>`), term);
    assert.match(html, /Em estoque até R\$\u00a050,00/, term);
    assert.doesNotMatch(html, /carta-050|href="\/buscar\?q=50"/, term);
    for (const slug of ["quadruplo", "triplo", "booster-op18", "unitario"]) {
      assert.match(html, new RegExp(`/selado/${slug}"`), `${term} ${slug}`);
    }
    for (const slug of ["booster-30-jp", "mini-lata", "kit-sylveon", "box-op18", "esgotado", "encomenda"]) {
      assert.doesNotMatch(html, new RegExp(`/selado/${slug}"`), `${term} ${slug}`);
    }
    // O guia vem antes da lista, e a lista antes do WhatsApp.
    assert.ok(html.indexOf("VER O GUIA DE PRESENTES") < html.indexOf("Em estoque até"), term);
    assert.ok(html.indexOf("Em estoque até") < html.indexOf("PERGUNTAR NO WHATSAPP"), term);
  }
});

test("busca sem preço não mostra a lista nem o guia", () => {
  const html = tela("xyzw");
  assert.doesNotMatch(html, /Em estoque até|GUIA DE PRESENTES/);
});

test("a página troca o \"Em estoque agora\" pela lista só quando ela tem produto", () => {
  const src = readFileSync(new URL("../app/buscar/page.tsx", import.meta.url), "utf8");
  assert.match(src, /const cap = priceCap\(term\);/);
  assert.match(src, /cheap\.length > 0 && result\.soldOut\.length === 0/);
  assert.match(src, /underPrice=\{byPrice\}/);
  assert.match(src, /\{!byPrice && <InStockNow sealed=\{catalog\.sealed\} \/>\}/);
  const bloco = readFileSync(new URL("../components/search/InStockNow.tsx", import.meta.url), "utf8");
  assert.match(bloco, /inStockNow\(sealed, SHOWN\)/);
});
