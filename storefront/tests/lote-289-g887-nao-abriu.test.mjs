// Lote 289 (G887, D8 do Designer): depois de tocar em abrir e a página continuar no app, a
// rolagem vai até a própria linha "Não abriu?", acima da barra; o link do carrinho tem 44 px.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const view = read("components/checkout/CheckoutView.tsx");
const notice = read("components/checkout/InAppCardNotice.tsx");
const early = read("components/checkout/InAppEarlyNotice.tsx");
const MARGIN = "scroll-mb-[calc(var(--barra-fixa,0px)+12px)]";

test("G887: a rolagem vai até a linha do ⋯, com block nearest, depois de pôr a linha na página", () => {
  const at = view.indexOf("const go = (url: string) => {");
  assert.ok(at > 0);
  const go = view.slice(at, view.indexOf("}, 1500);", at));
  assert.match(go, /flushSync\(\(\) => setOutsideTried\(true\)\);/);
  assert.match(go, /getElementById\("inapp-card-manual"\) \?\?\s*document\.getElementById\("inapp-early-manual"\) \?\?/);
  assert.match(go, /scrollIntoView\(\{ behavior: "smooth", block: "nearest" \}\)/);
  assert.doesNotMatch(go, /block: "center"/);
});

test("G887: as duas linhas do ⋯ guardam a altura da barra embaixo", () => {
  assert.ok(notice.includes(`<p id="inapp-card-manual" className={\`${MARGIN} `));
  assert.ok(early.includes(`<p id="inapp-early-manual" className="${MARGIN} `));
  const css = read("app/globals.css");
  // G1288: a folga de sempre continua dentro do max().
  assert.match(css, /--barra-fixa: max\(\s*calc\(/);
});

test("G887: \"Ou copie o link do carrinho\" tem 44 px de toque", () => {
  assert.match(notice, /onClick=\{onCopy\}\s*className="[^"]*\binline-flex min-h-\[44px\] items-center\b[^"]*"/);
});
