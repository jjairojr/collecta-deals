import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// O mesmo carregador de .tsx do teste do G950.
registerHooks({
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

const { default: BuyBar } = await import("../components/product/BuyBar.tsx");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const barra = readFileSync(path.join(root, "components/product/BuyBar.tsx"), "utf8");

const html = (props) =>
  renderToStaticMarkup(createElement(BuyBar, { title: "Carta", price: "R$ 1.234,56", ...props }, createElement("a", null, "VER CARRINHO")));

test("G980: abaixo de 375 px o no Pix sai da tela, e o leitor de tela segue lendo", () => {
  const com = html({ priceNote: "no Pix" });
  assert.match(
    com,
    /<div class="mt-0\.5 whitespace-nowrap text-white"><strong class="text-\[18px\]">R\$ 1\.234,56<\/strong><span class="text-\[13px\] text-\[#c9c9d1\] max-\[375px\]:sr-only"> no Pix<\/span><\/div>/,
  );
  // Só some da tela: nada de hidden, que tiraria também do leitor de tela.
  assert.doesNotMatch(com, /max-\[\d+px\]:hidden/);
  // O corte é em 375 px: no Tailwind 4, max-[375px] vale para largura menor que 375.
  assert.equal(barra.split("max-[375px]:sr-only").length - 1, 1);
});

test("G980: o preço não muda, com ou sem o no Pix", () => {
  const com = html({ priceNote: "no Pix" });
  const sem = html({});
  for (const h of [com, sem]) {
    assert.match(h, /<strong class="text-\[18px\]">R\$ 1\.234,56<\/strong>/);
  }
  assert.doesNotMatch(sem, /no Pix/);
  assert.match(barra, /<strong className="text-\[18px\]">\{price\}<\/strong>/);
});
