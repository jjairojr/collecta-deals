import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import "./hooks.mjs";

// Lote 164 (G526, Jairo 12/12/2026: "Fala isso na home na hora que a pessoa entrar para ela já saber"):
// uma faixa parada no topo, com o mínimo e a quantidade de boosters vindos do servidor.
const regra = await import("../lib/free-shipping.ts");
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

const b30 = (qty) => ({ qty, name: "Pokémon Booster Coleção de 30 Anos Japonês" });

test("a frase da faixa segue as duas regras do servidor, diz qual booster conta, e some sem nenhuma", () => {
  assert.equal(regra.freeShippingBanner(300, b30(3)), "Frete grátis a partir de R$ 300 ou com 3 boosters 30 Anos");
  assert.equal(regra.freeShippingBanner(450, b30(4)), "Frete grátis a partir de R$ 450 ou com 4 boosters 30 Anos");
  assert.equal(regra.freeShippingBanner(300, null), "Frete grátis a partir de R$ 300");
  assert.equal(regra.freeShippingBanner(300, b30(0)), "Frete grátis a partir de R$ 300");
  assert.equal(regra.freeShippingBanner(0, b30(3)), "Frete grátis com 3 boosters 30 Anos");
  assert.equal(regra.freeShippingBanner(0, null), null);
  assert.match(regra.freeShippingBanner(299.9, b30(3)), /^Frete grátis a partir de R\$\s299,90 ou com 3 boosters 30 Anos$/);
  // O nome curto sai do nome do booster no catálogo; outro booster, outro nome.
  assert.equal(regra.boosterShortName("Booster Coleção de 25 anos"), "25 Anos");
  assert.equal(
    regra.freeShippingBanner(300, { qty: 3, name: "Booster Coleção de 25 anos" }),
    "Frete grátis a partir de R$ 300 ou com 3 boosters 25 Anos",
  );
  // Sem "<n> Anos" no nome, a faixa não promete frete para qualquer booster: fica só o valor.
  assert.equal(regra.boosterShortName("Booster Mega Evolução"), null);
  assert.equal(regra.freeShippingBanner(300, { qty: 3, name: "Booster Mega Evolução" }), "Frete grátis a partir de R$ 300");
  assert.equal(regra.freeShippingBanner(0, { qty: 3, name: "Booster Mega Evolução" }), null);
  // Nunca "levando N boosters" solto (designer, msg 3177).
  assert.doesNotMatch(regra.freeShippingBanner(300, b30(3)), /levando/);
});

test("a faixa fica no topo de toda página da loja, fora da barra que corre e da trava da pré-venda", () => {
  const layout = le("app/layout.tsx");
  assert.match(layout, /const boosterDeal = boosterDealFor\(catalog\.freeShippingBooster, catalog\.sealed\);/);
  const faixa = layout.indexOf("<FreeShippingStrip minBRL={catalog.freeShippingMinBRL} booster={boosterDeal} />");
  assert.ok(faixa > layout.indexOf("<ShopTop>"), "dentro do topo da loja");
  assert.ok(faixa < layout.indexOf("<DeadlineBar"), "antes da barra, fora da trava da pré-venda");

  const tira = le("components/chrome/FreeShippingStrip.tsx");
  assert.doesNotMatch(tira, /use client|animate-|marquee|hidden/);
  assert.match(tira, /freeShippingBanner\(minBRL, booster\)/);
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
  for (const nome of ["export function boosterShortName", "export function freeShippingBanner"]) {
    const inicio = fonte.indexOf(nome);
    assert.ok(inicio > 0, nome);
    const ajudante = fonte.slice(inicio, fonte.indexOf("\n}\n", inicio));
    assert.doesNotMatch(ajudante, /\d{2}|PAC_MAX|freeShippingRange|30 Anos/, nome);
  }
  for (const [min, qty] of [[300, 3], [600, 3], [4400, 2]]) {
    assert.doesNotMatch(regra.freeShippingBanner(min, b30(qty)), / a R\$|até|4\.400$/);
  }
});
