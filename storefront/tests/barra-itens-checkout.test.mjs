import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 111, parte 2: a barra de baixo do checkout no celular diz quantos itens vão e abre a lista.
const { unitCount, unitsLabel } = await import("../lib/units.ts");
const tela = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8");
const barra = tela.slice(tela.indexOf("ref={payBar}"), tela.indexOf("function PickupPlace"));

test("conta unidades, não linhas", () => {
  assert.equal(unitCount([]), 0);
  assert.equal(unitCount([{ qty: 1 }]), 1);
  assert.equal(unitCount([{ qty: 3 }, { qty: 1 }]), 4);
  assert.equal(unitsLabel(1), "1 item");
  assert.equal(unitsLabel(2), "2 itens");
  assert.equal(unitsLabel(4), "4 itens");
});

test("o total da barra é um botão que abre a lista, em qualquer etapa", () => {
  assert.match(barra, /<button\s+type="button"\s+onClick=\{\(\) => setBarItems\(\(v\) => !v\)\}\s+aria-expanded=\{barItems\}\s+aria-controls="checkout-bar-itens"/);
  assert.match(barra, /\{unitsLabel\(units\)\}/);
  assert.match(tela, /const units = unitCount\(lines\);/);
  assert.match(barra, /\{barItems && \(\s*<div id="checkout-bar-itens"/);
  assert.doesNotMatch(barra.slice(0, barra.indexOf("{barItems && (")), /step ===/, "nada de etapa para abrir");
  // A mesma lista do resumo, com o link do carrinho de 44px.
  assert.equal((tela.match(/\{itemRows\}/g) ?? []).length, 2);
  assert.match(barra, /href="\/carrinho"\s+className="inline-flex min-h-11 items-center/);
  // Trocar de etapa fecha a lista, para ela não cobrir o formulário.
  assert.match(tela, /useEffect\(\(\) => setBarItems\(false\), \[step\]\);/);
});

test("preço, frete e etapas não mudam: o total da barra é o mesmo", () => {
  assert.match(barra, /\{brl\(totalCents\)\}/);
  assert.match(barra, /\{methodNote\}/);
});
