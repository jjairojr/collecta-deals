import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import "./hooks.mjs";

// G529 (lote 166): no celular, o aviso do frete grátis fica numa linha curta em cima da barra fixa
// do carrinho, à vista sem rolar. A mesma conta da caixa do Resumo, sem teto (Jairo, 13/12/2026).
const { cartBarFreeShipping } = await import("../lib/free-shipping.ts");
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("faltando reais: Faltam R$ X para o frete grátis", () => {
  assert.deepEqual(cartBarFreeShipping(300, 16770, false), { kind: "missing", amount: "R$ 132,30" });
  assert.deepEqual(cartBarFreeShipping(300, 29999, false), { kind: "missing", amount: "R$ 0,01" });
});

test("do mínimo para cima, em qualquer valor: liberado", () => {
  for (const cents of [30000, 30339, 440001, 900000, 5000000]) {
    assert.deepEqual(cartBarFreeShipping(300, cents, false), { kind: "free" }, cents);
  }
});

test("sem mínimo no servidor, ou com o aviso do envelope no Resumo: sem linha", () => {
  assert.equal(cartBarFreeShipping(0, 16770, false), null);
  assert.equal(cartBarFreeShipping(0, 900000, false), null);
  assert.equal(cartBarFreeShipping(300, 2000, true), null);
  // O envelope só troca o "Faltam": com o mínimo atingido a linha continua.
  assert.deepEqual(cartBarFreeShipping(300, 30000, true), { kind: "free" });
});

test("a linha nunca escreve booster, nem com a regra dos boosters ligada (G548)", () => {
  // Valores dos dois lados do mínimo, com e sem envelope: a linha só fala em reais.
  for (const cents of [0, 5590, 16770, 27950, 29999, 30000, 33540, 900000]) {
    for (const envelope of [false, true]) {
      const linha = cartBarFreeShipping(300, cents, envelope);
      assert.doesNotMatch(JSON.stringify(linha ?? {}), /booster/i, `${cents} ${envelope}`);
    }
  }
  // A função não recebe mais o estado dos boosters, e a tela não passa nada sobre eles.
  assert.equal(cartBarFreeShipping.length, 3);
  const tela = le("components/cart/CartView.tsx");
  const chamada = tela.slice(tela.indexOf("const barLine = cartBarFreeShipping("), tela.indexOf(");", tela.indexOf("const barLine = cartBarFreeShipping(")));
  assert.doesNotMatch(chamada, /booster/i);
  const linhaNaTela = tela.slice(tela.indexOf("data-linha-frete-barra"), tela.indexOf("</p>", tela.indexOf("data-linha-frete-barra")));
  assert.doesNotMatch(linhaNaTela, /booster/i);
});

test("o carrinho põe a linha na barra fixa e abre o espaço dela", () => {
  const tela = le("components/cart/CartView.tsx");
  assert.match(tela, /const barLine = cartBarFreeShipping\(\s*freeShippingMinBRL,\s*total,\s*showsEnvelopeNote\(/);
  assert.match(tela, /\{barLine && \(\s*<p data-linha-frete-barra className="barra-fixa-alta /);
  assert.match(tela, /✓ Frete grátis liberado/);
  assert.match(tela, /Faltam <span className="text-brand">\{barLine\.amount\}<\/span> para o frete grátis/);
  assert.doesNotMatch(tela, /p\/ frete/);
  assert.match(tela, /`Frete grátis liberado \$\{FREE_OPTION\}\.`/);
  assert.doesNotMatch(tela, /Frete grátis liberado: /);
  const css = le("app/globals.css");
  // G1288: a 100% a folga é a de sempre; com letra grande, a altura medida da barra, se maior.
  assert.match(css, /--barra-fixa: max\(\s*calc\(92px \+ var\(--barra-fixa-linha, 0px\) \+ /);
  assert.match(css, /body:has\(\.barra-fixa-alta\) \{\s*--barra-fixa-linha: 26px;/);
});
