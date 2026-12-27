import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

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

// G848: a descrição da home (texto do Designer) e G846: "às 20h" sem quebra na linha de retirada.
const TEXTO =
  "Loja física de card games em Goiânia, no Setor Oeste (Galeria Badra). Compre no site e retire grátis. Pokémon, One Piece e Riftbound originais.";
const ANTIGO =
  "Loja de card games (TCG) com cartinhas Pokémon, One Piece e Riftbound: booster box, ETB, blister e cartas avulsas originais, conferidos um a um. Pix ou cartão, envio para todo o Brasil e loja física em Goiânia.";
const ler = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("a home usa o texto do Designer na description, no og e no twitter", () => {
  assert.equal(TEXTO.length, 143);
  const home = ler("../app/page.tsx");
  assert.ok(home.includes(`"${TEXTO}"`));
  assert.match(home, /description: HOME_DESCRIPTION,\n/);
  assert.match(home, /openGraph: \{ type: "website", locale: "pt_BR", siteName: "Collecta", description: HOME_DESCRIPTION \}/);
  assert.match(home, /twitter: \{ card: "summary_large_image", description: HOME_DESCRIPTION \}/);
});

test("o layout fica com a descrição de antes, para carrinho, checkout e conta", () => {
  const layout = ler("../app/layout.tsx");
  assert.ok(layout.includes(`"${ANTIGO}"`));
  assert.ok(!layout.includes(TEXTO));
  for (const page of ["../app/carrinho/page.tsx", "../app/checkout/page.tsx"]) {
    let src = "";
    try {
      src = ler(page);
    } catch {
      continue;
    }
    assert.ok(!src.includes(TEXTO), page);
  }
});

const { default: GiftPickupLine } = await import("../components/promo/GiftPickupLine.tsx");
const { GIFT_PICKUP_LINE } = await import("../lib/gift-pickup.ts");
const { createElement } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");

test("a linha de retirada deixa \"às 20h\" junto, com espaço fixo", () => {
  for (const bar of [true, false]) {
    const html = renderToStaticMarkup(createElement(GiftPickupLine, { initial: true, href: "/guia/presente-pokemon-ate-100", bar }));
    assert.ok(html.includes("às\u00a020h"), `bar=${bar}`);
    assert.ok(!html.includes("às 20h"), `bar=${bar}`);
    // O resto da frase é o mesmo da lib.
    assert.ok(html.includes(GIFT_PICKUP_LINE.replace("às 20h", "às\u00a020h")), `bar=${bar}`);
  }
});
