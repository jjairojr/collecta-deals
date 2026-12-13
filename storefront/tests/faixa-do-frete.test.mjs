import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import "./hooks.mjs";

// Lote 164 (G526, Jairo 12/12/2026: "Fala isso na home na hora que a pessoa entrar para ela já saber"):
// uma faixa parada no topo, com o mínimo e a quantidade de boosters vindos do servidor.
const regra = await import("../lib/free-shipping.ts");
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("a frase da faixa segue as duas regras do servidor, e some sem nenhuma", () => {
  assert.equal(regra.freeShippingBanner(300, 3), "Frete grátis a partir de R$ 300 ou levando 3 boosters");
  assert.equal(regra.freeShippingBanner(450, 4), "Frete grátis a partir de R$ 450 ou levando 4 boosters");
  assert.equal(regra.freeShippingBanner(300, 0), "Frete grátis a partir de R$ 300");
  assert.equal(regra.freeShippingBanner(0, 3), "Frete grátis levando 3 boosters");
  assert.equal(regra.freeShippingBanner(0, 0), null);
  assert.match(regra.freeShippingBanner(299.9, 3), /^Frete grátis a partir de R\$\s299,90 ou levando 3 boosters$/);
});

test("a faixa fica no topo de toda página da loja, fora da barra que corre e da trava da pré-venda", () => {
  const layout = le("app/layout.tsx");
  assert.match(layout, /const boosterDeal = boosterDealFor\(catalog\.freeShippingBooster, catalog\.sealed\);/);
  const faixa = layout.indexOf("<FreeShippingStrip minBRL={catalog.freeShippingMinBRL} boosterQty={boosterDeal?.qty ?? 0} />");
  assert.ok(faixa > layout.indexOf("<ShopTop>"), "dentro do topo da loja");
  assert.ok(faixa < layout.indexOf("<DeadlineBar"), "antes da barra, fora da trava da pré-venda");

  const tira = le("components/chrome/FreeShippingStrip.tsx");
  assert.doesNotMatch(tira, /use client|animate-|marquee|hidden/);
  assert.match(tira, /freeShippingBanner\(minBRL, boosterQty\)/);
  assert.match(tira, /if \(!text\) \{\s+return null;/);
  assert.match(tira, /href="\/frete"/);

  // A barra que corre no celular não repete o frete.
  const barra = le("components/chrome/AnnouncementBar.tsx").replace(/^\s*\/\/.*$/gm, "");
  assert.doesNotMatch(barra, /FRETE|freeShipping/);
});

test("a faixa não tem valor fixo nem o teto: tudo vem do servidor", () => {
  for (const f of ["components/chrome/FreeShippingStrip.tsx", "app/layout.tsx"]) {
    assert.doesNotMatch(le(f), /R\$\s?\d|4\.400|PAC_MAX/, f);
  }
  const fonte = le("lib/free-shipping.ts");
  const inicio = fonte.indexOf("export function freeShippingBanner");
  const ajudante = fonte.slice(inicio, fonte.indexOf("\n}\n", inicio));
  assert.doesNotMatch(ajudante, /\d{3}|PAC_MAX|freeShippingRange/);
  for (const [min, qty] of [[300, 3], [600, 3], [4400, 2]]) {
    assert.doesNotMatch(regra.freeShippingBanner(min, qty), / a R\$|até|4\.400$/);
  }
});
