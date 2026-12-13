import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import "./hooks.mjs";

// G529 (lote 166): no celular, o aviso do frete grátis fica numa linha curta em cima da barra fixa
// do carrinho, à vista sem rolar. A mesma conta da caixa do Resumo, sem teto (Jairo, 13/12/2026).
const { cartBarFreeShipping } = await import("../lib/free-shipping.ts");
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const SEM = { state: "none" };

test("faltando reais: Faltam R$ X para o frete grátis", () => {
  assert.deepEqual(cartBarFreeShipping(300, 16770, SEM, false), { kind: "missing", verb: "Faltam", amount: "R$ 132,30" });
  assert.deepEqual(cartBarFreeShipping(300, 29999, SEM, false), { kind: "missing", verb: "Faltam", amount: "R$ 0,01" });
});

test("do mínimo para cima, em qualquer valor: liberado", () => {
  for (const cents of [30000, 30339, 440001, 900000, 5000000]) {
    assert.deepEqual(cartBarFreeShipping(300, cents, SEM, false), { kind: "free" }, cents);
  }
});

test("sem mínimo no servidor, ou com o aviso do envelope no Resumo: sem linha", () => {
  assert.equal(cartBarFreeShipping(0, 16770, SEM, false), null);
  assert.equal(cartBarFreeShipping(0, 900000, SEM, false), null);
  assert.equal(cartBarFreeShipping(300, 2000, SEM, true), null);
  // O envelope só troca o "Faltam": com o mínimo atingido a linha continua.
  assert.deepEqual(cartBarFreeShipping(300, 30000, SEM, true), { kind: "free" });
});

test("regra dos boosters, se voltar: conta as unidades até os reais liberarem", () => {
  assert.deepEqual(cartBarFreeShipping(300, 16770, { state: "missing", missing: 2 }, false), {
    kind: "missing",
    verb: "Faltam",
    amount: "2 boosters",
  });
  assert.deepEqual(cartBarFreeShipping(300, 16770, { state: "missing", missing: 1 }, false), {
    kind: "missing",
    verb: "Falta",
    amount: "1 booster",
  });
  assert.deepEqual(cartBarFreeShipping(300, 16770, { state: "free" }, false), { kind: "free" });
  assert.deepEqual(cartBarFreeShipping(300, 30000, { state: "missing", missing: 2 }, false), { kind: "free" });
});

test("o carrinho põe a linha na barra fixa e abre o espaço dela", () => {
  const tela = le("components/cart/CartView.tsx");
  assert.match(tela, /const barLine = cartBarFreeShipping\(\s*freeShippingMinBRL,\s*total,\s*cartBoosterState\(boosterDeal, lines\),/);
  assert.match(tela, /\{barLine && \(\s*<p data-linha-frete-barra className="barra-fixa-alta /);
  assert.match(tela, /✓ Frete grátis liberado/);
  assert.match(tela, /\{barLine\.verb\} <span className="text-brand">\{barLine\.amount\}<\/span> para o frete grátis/);
  assert.doesNotMatch(tela, /p\/ frete/);
  assert.match(tela, /`Frete grátis liberado \$\{FREE_OPTION\}\.`/);
  assert.doesNotMatch(tela, /Frete grátis liberado: /);
  const css = le("app/globals.css");
  assert.match(css, /--barra-fixa: calc\(92px \+ var\(--barra-fixa-linha, 0px\) \+ /);
  assert.match(css, /body:has\(\.barra-fixa-alta\) \{\s*--barra-fixa-linha: 26px;/);
});
