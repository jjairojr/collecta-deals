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
  // G969: o total mostrado é o de sempre, menos o frete que ainda espera a cotação nova.
  assert.match(barra, /\{brl\(shownTotalCents\)\}/);
  // Lote 167 (G535): a nota da barra é a curta, que cabe a 360 (ver checkoutBarNote).
  assert.match(barra, /\{shippingWaits \? SHIPPING_PENDING_TEXT\[payment\] : barNote\}/);
});

test("ajustes do Designer: nome inteiro, sem corte (G1345), rótulo de 13px e a lista fecha no foco de um campo", () => {
  const linhas = tela.slice(tela.indexOf("const itemRows ="), tela.indexOf("const units ="));
  assert.match(linhas, /<span className="break-words text-white">\s*\{l\.qty\}×/);
  assert.doesNotMatch(linhas, /line-clamp|truncate[^"]*text-white/);
  assert.match(linhas, /\{l\.qty\}× \{lineName\(l\)\}/);
  assert.match(linhas, /className="block truncate text-xs text-muted">\{l\.meta\}/);
  assert.match(barra, /text-\[13px\] font-semibold text-brand-soft underline/);
  assert.match(barra, /<ChevronDown size=\{16\} aria-hidden \/> : <ChevronUp size=\{16\} aria-hidden \/>/);
  assert.match(tela, /onFocusCapture=\{\(e\) => \{\s*if \(\s*e\.target instanceof HTMLInputElement \|\|\s*e\.target instanceof HTMLTextAreaElement \|\|\s*e\.target instanceof HTMLSelectElement\s*\) \{\s*setBarItems\(false\);/);
});
