import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1038: o aviso NO CARRINHO fica embaixo, um pouco menor no celular, com o nome em até 2
// linhas. Regra em review/design.md, seção "G1036 + G1038 + G1037". Texto e tempo iguais.
// Os testes 4 e 5 do Designer (rolagem e 320 com oferta) são do lab.
const ler = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const toast = ler("components/cart/CartToast.tsx");
const classe = (trecho) => toast.match(new RegExp(`className="([^"]*)"[^>]*>\\s*${trecho}`))?.[1] ?? "";
const tem = (cls, ...nomes) => nomes.every((n) => cls.split(/\s+/).includes(n));

const { inCartText, capText } = await import("../lib/cart-notice.ts");
const { MAX_LINE_QTY } = await import("../lib/cart-add.ts");

test("G1038.1: o nome do produto vai em até 2 linhas, sem reticências na 1ª", () => {
  const entrou = classe("\\{lineTitle\\(shown\\)\\}<\\/div>\\s*<\\/>\\s*\\) : \\(");
  const limite = toast.match(/\{capText\(shown\.stock\)\}<\/div>\s*<div className="([^"]*)">\{lineTitle\(shown\)\}/)?.[1] ?? "";
  assert.ok(entrou && limite, "as duas linhas do nome");
  for (const cls of [entrou, limite]) {
    assert.ok(tem(cls, "line-clamp-2", "break-words"), cls);
    assert.ok(!tem(cls, "truncate"), cls);
  }
  assert.ok(tem(entrou, "text-[13px]", "leading-[18px]", "font-bold", "text-white"), entrou);
  assert.ok(!/\{lineTitle\(shown\)\}/.test(toast.match(/<div className="[^"]*\btruncate\b[^"]*">[^<]*<\/div>/g)?.join("") ?? ""));
});

test("G1038.2: embaixo, igual a antes; em cima, a 8 px do topo (design.md:16647)", () => {
  const base = toast.match(/className=\{`(fixed [^`$]*) \$\{SIDE\[side\]\.box\}`\}/)?.[1] ?? "";
  assert.ok(tem(base, "fixed", "z-50", "inset-x-3", "sm:inset-x-auto", "sm:right-6", "sm:w-[360px]"), base);
  assert.ok(!tem(base, "inset-x-4"), base);
  const lado = (nome) => toast.match(new RegExp(`${nome}: \\{\\s*box: "([^"]*)",\\s*rise: "([^"]*)",\\s*close: "([^"]*)"`))?.slice(1) ?? [];
  const [baixo, sobeBaixo, xBaixo] = lado("bottom");
  const [cima, sobeCima, xCima] = lado("top");
  assert.equal(baixo, "bottom-[calc(0.5rem+var(--barra-fixa,0px))] sm:bottom-[calc(1rem+var(--barra-fixa,0px))]");
  assert.equal(cima, "top-[max(0.5rem,env(safe-area-inset-top))] sm:top-6");
  assert.equal(sobeBaixo, "animate-rise");
  assert.equal(sobeCima, "animate-drop");
  assert.equal(xBaixo, "-top-8");
  assert.equal(xCima, "-bottom-8");
  assert.doesNotMatch(toast, /onMouseEnter|onMouseLeave/);
  // Por dentro, um pouco menor no celular.
  assert.match(toast, /<div className=\{`sticker \$\{SIDE\[side\]\.rise\} relative rounded-\[12px\] bg-outline p-3 sm:p-3\.5 \[--sh:5px\]`\}>/);
  assert.match(toast, /<span className="grid h-8 w-8 shrink-0 place-items-center[^"]*">\s*OK\s*<\/span>/);
  assert.match(toast, /<FreeShippingNudgeBar bar=\{bar\} className="mt-2 border-t-2 border-surface pt-2" \/>/);
  assert.match(toast, /<div className="mt-2 flex items-center gap-3 border-t-2 border-surface pt-2">\s*<div className="min-w-0 flex-1">\s*<div className="font-pixel text-\[8px\] text-brand-soft">PROTEJA A CARTA/);
  assert.doesNotMatch(toast, /\bmt-3\b|\bpt-3\b|\bh-9\b/);
});

test("G1038.3: o texto do aviso e o tempo não mudam", () => {
  assert.equal(inCartText(1), "NO CARRINHO: 1");
  assert.equal(inCartText(3), "NO CARRINHO: 3");
  assert.equal(capText(1), "Só temos 1, e já está no carrinho.");
  assert.equal(capText(2), "Só temos 2, e já estão no carrinho.");
  assert.equal(capText(undefined), `O limite é ${MAX_LINE_QTY} por compra, e já estão no carrinho.`);
  assert.match(toast, /\{inCartText\(qty\)\}/);
  assert.match(toast, />\s*VER\s*<\/Link>/);
  assert.match(toast, /PROTEJA A CARTA/);
  assert.match(toast, /offer \? 7000 : 2600/);
});

test("G1038.4: nada de travar a âncora de rolagem da página inteira", () => {
  for (const f of ["components/cart/CartToast.tsx", "app/globals.css"]) {
    assert.doesNotMatch(ler(f), /overflow-?anchor/i, f);
  }
});

// Sem o comentário, para as regras não acharem o texto do comentário.
const codigo = toast.replace(/\/\/[^\n]*/g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

test("G1038.5: o toque é ouvido com capture, fora do aviso, e o limite é 45%", () => {
  assert.match(codigo, /const TOP_LIMIT = 0\.45;/);
  assert.match(codigo, /window\.addEventListener\("pointerdown", onDown, \{ capture: true, passive: true \}\);/);
  assert.match(codigo, /window\.removeEventListener\("pointerdown", onDown, \{ capture: true \}\);/);
  const onDown = codigo.slice(codigo.indexOf("const onDown"), codigo.indexOf("window.addEventListener"));
  assert.match(onDown, /closest\?\.\("\[data-aviso-carrinho\]"\)\) return;\s*tapY\.current = e\.clientY;/);
  // Não fecha ao tocar fora nem ao rolar: o toque só guarda o lugar.
  assert.doesNotMatch(onDown, /setVisible|setHover/);
  assert.doesNotMatch(codigo, /"scroll"|onScroll|"touchmove"|"wheel"/);
  assert.match(codigo, /<div\s+data-aviso-carrinho\s+className=\{`fixed /);
  assert.match(codigo, /setSide\(y !== null && y < window\.innerHeight \* TOP_LIMIT \? "bottom" : "top"\);/);
  assert.match(codigo, /useState<"top" \| "bottom">\("top"\)/);
});

test("G1038.6: o lado só muda com o aviso fechado", () => {
  const efeito = codigo.slice(codigo.indexOf("if (!lastAdded)"), codigo.indexOf("}, [lastAdded]);"));
  const i = efeito.indexOf("if (!visibleRef.current) {");
  assert.ok(i > 0, efeito);
  assert.ok(efeito.indexOf("setSide(") > i && efeito.indexOf("setSide(") < efeito.indexOf("setVisible(true)"), efeito);
  assert.equal(codigo.split("setSide(").length - 1, 1);
  assert.match(codigo, /visibleRef\.current = visible;/);
});

test("G1038.7: hover só com o mouse; no toque o tempo corre sempre", () => {
  assert.match(codigo, /onPointerEnter=\{\(e\) => \{\s*if \(e\.pointerType === "mouse"\) setHover\(true\);\s*\}\}/);
  assert.match(codigo, /onPointerLeave=\{\(\) => setHover\(false\)\}/);
  assert.equal(codigo.split("setHover(true)").length - 1, 1);
});

test("G1038.8: o × muda de canto e mantém o toque de 44 px", () => {
  const i = toast.indexOf('aria-label="Fechar aviso"');
  const cls = toast.slice(i).match(/className=\{`([^`]*)`\}/)?.[1] ?? "";
  assert.equal(cls, "absolute -right-5 ${SIDE[side].close} grid h-11 w-11 place-items-center");
});

test("G1038.9: animate-drop em shared/arcade.css, parado com menos movimento", () => {
  const css = ler("../shared/arcade.css");
  const kf = css.match(/@keyframes drop \{([\s\S]*?)\n\}/)?.[1] ?? "";
  assert.match(kf, /from \{\s*opacity: 0;\s*transform: translateY\(-8px\);\s*\}/);
  assert.match(kf, /to \{\s*opacity: 1;\s*transform: translateY\(0\);\s*\}/);
  assert.match(css, /\.animate-drop \{\s*animation: drop 0\.35s ease both;\s*\}/);
  const menos = css.match(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/)?.[1] ?? "";
  assert.match(menos, /\.animate-rise,\s*\.animate-drop \{\s*animation: none;/);
  assert.match(css, /@keyframes rise \{\s*from \{\s*opacity: 0;\s*transform: translateY\(8px\);/);
});
