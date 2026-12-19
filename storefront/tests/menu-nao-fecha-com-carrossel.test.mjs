import "./hooks.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

// G796: na home, a lista do POKEMON aberta pelo toque e o MAIS aberto pelo clique fechavam
// sozinhos em 3 a 5 s. A lista fechava com qualquer rolagem, e o carrossel do topo rola a
// própria faixa a cada 5,5 s. Agora só fecha a rolagem que move o botão: a da página ou a de
// um elemento com o botão dentro (no celular, a barra que rola de lado).
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/link") {
      return next("next/link.js", ctx);
    }
    if (spec === "next/navigation") {
      return { url: "data:text/javascript,export const usePathname = () => '/'", shortCircuit: true };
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

const fonte = fileURLToPath(new URL("../components/chrome/TabBar.tsx", import.meta.url));
const { rolagemMoveBotao } = await import("../components/chrome/TabBar.tsx");

// Uma árvore mínima, como a da home: página > topo > barra (rola de lado no celular) > botão,
// e página > carrossel > faixa que rola sozinha.
const no = (pai) => {
  const n = {
    pai,
    contains(outro) {
      for (let x = outro; x; x = x.pai) {
        if (x === n) {
          return true;
        }
      }
      return false;
    },
  };
  return n;
};
const pagina = no(null);
const topo = no(pagina);
const barra = no(topo);
const botao = no(barra);
const carrossel = no(pagina);
const faixa = no(carrossel);
const itemDaLista = no(botao.pai);

test("a rolagem do carrossel da home não fecha a lista", () => {
  assert.equal(typeof rolagemMoveBotao, "function", "TabBar não decide qual rolagem fecha a lista");
  assert.equal(rolagemMoveBotao(faixa, botao), false);
  assert.equal(rolagemMoveBotao(carrossel, botao), false);
  assert.equal(rolagemMoveBotao(itemDaLista, botao), false);
});

test("a rolagem da página e a da barra do celular ainda fecham a lista", () => {
  assert.equal(typeof rolagemMoveBotao, "function", "TabBar não decide qual rolagem fecha a lista");
  assert.equal(rolagemMoveBotao(pagina, botao), true);
  assert.equal(rolagemMoveBotao(topo, botao), true);
  assert.equal(rolagemMoveBotao(barra, botao), true);
  // sem alvo conhecido ou sem botão, fecha como antes
  assert.equal(rolagemMoveBotao({}, botao), true);
  assert.equal(rolagemMoveBotao(null, botao), true);
  assert.equal(rolagemMoveBotao(faixa, null), true);
});

test("a lista do jogo e o MAIS usam essa regra na rolagem; toque fora, tela e Esc seguem iguais", () => {
  const src = readFileSync(fonte, "utf8");
  assert.match(src, /document\.addEventListener\("scroll", onScroll, true\)/);
  assert.match(src, /rolagemMoveBotao\(e\.target, triggerRef\.current\)/);
  assert.doesNotMatch(src, /addEventListener\("scroll", close/);
  assert.match(src, /document\.addEventListener\("pointerdown", close\)/);
  assert.match(src, /window\.addEventListener\("resize", close\)/);
  assert.match(src, /document\.addEventListener\("keydown", onKey\)/);
  // os dois menus de toque passam pelo mesmo gancho
  assert.equal(src.match(/= useTapMenu\(\)/g)?.length, 2);
});
