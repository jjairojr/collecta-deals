import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { telas } from "./letra-grande-telas.mjs";

// G1369 (design.md "G1369", Designer 27/12): com zoom 150% e 200% a aba do passo atual ficava com
// 16 a 23 px e o número e o nome saíam do botão; com zoom 200% o CEP "00000-000" cortava. A fila
// das abas quebra de linha, o passo atual nunca fica menor que o conteúdo, e abaixo de 200 px (só
// com zoom) a página e o cartão da etapa ficam com 8 px de margem em vez de 20.

const ler = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const hoje = await telas();
const classes = (html, re) => [...html.matchAll(re)].map((m) => m[1]);

test("G1369.1: a fila das abas quebra de linha com letra grande", () => {
  const [ol] = classes(hoje.passos, /<ol class="([^"]*)"/g);
  assert.equal(ol, "grid grid-cols-4 gap-2 @max-[12.5em]:flex @max-[12.5em]:flex-wrap @max-[12.5em]:gap-1.5");
});

test("G1369.2: o passo atual nunca fica menor que o conteúdo; os outros seguem quadrados de 44 px", () => {
  const li = classes(hoje.passos, /<li class="([^"]*)"/g);
  assert.deepEqual(li, [
    "@max-[12.5em]:w-11 @max-[12.5em]:shrink-0",
    "@max-[12.5em]:min-w-fit @max-[12.5em]:flex-1",
    "@max-[12.5em]:w-11 @max-[12.5em]:shrink-0",
    "@max-[12.5em]:w-11 @max-[12.5em]:shrink-0",
  ]);
  assert.doesNotMatch(hoje.passos, /min-w-0/);
});

test("G1369.3: o cartão da etapa tem 8 px de margem abaixo de 200 px, e o resto não muda", () => {
  const [section] = classes(hoje.etapa, /<section class="([^"]*)"/g);
  assert.equal(section, "sticker rounded-[14px] bg-surface p-5 sm:p-6 [--sh:5px] @container max-[199px]:p-2");
});

test("G1369.4: a página do checkout tem 8 px de lado abaixo de 200 px; o Container não muda", () => {
  const view = ler("components/checkout/CheckoutView.tsx");
  assert.match(view, /<Container narrow className="pb-32 pt-2 lg:pb-9 max-\[199px\]:px-2">/);
  assert.equal(view.split("max-[199px]").length - 1, 1, "só o Container do checkout");
  assert.match(ler("components/ui/Container.tsx"), /px-5 sm:px-7 \$\{className\}/);
});
