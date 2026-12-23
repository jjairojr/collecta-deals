// G984 (botão TODAS NO CARRINHO numa linha), G985 (a linha de espera do frete não empurra a
// lista) e o pacote M-P de 1 carta (mutante J2 da QA na #432). Designer, fila do lab 22/12.
import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const { cardTitle, cardDescription } = await import("../lib/titles.ts");
const { shippingPending } = await import("../lib/quote-wait.ts");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => readFileSync(path.join(root, f), "utf8");
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const single = code(read("components/product/SingleDetailView.tsx"));
const view = code(read("components/checkout/CheckoutView.tsx"));

test("G984: com tudo no carrinho, o botão pede até 236 px, sem passar da caixa, e não quebra a linha", () => {
  const at = single.indexOf("ref={addButton}");
  const button = single.slice(at, single.indexOf(">", single.indexOf("className=", at)));
  // Lote 300 (G1001): com o foco no botão ele fica aria-disabled, com a mesma cara.
  assert.match(
    button,
    /className=\{`arcade-press sticker order-3 \$\{room === 0 \? "min-w-\[min\(236px,100%\)\] whitespace-nowrap max-\[359px\]:text-\[10px\]" : "min-w-\[220px\]"\} flex-1 rounded-\[10px\] bg-brand px-6 py-3\.5 font-pixel text-\[11px\] text-white \[--sh:6px\] disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-not-allowed aria-disabled:opacity-60 sm:order-2`\}/,
  );
  // Com unidades livres (ADICIONAR), o botão fica como era: 220 px, sem o nowrap e com 11 px.
  assert.equal((single.match(/min-w-\[min\(236px,100%\)\]/g) ?? []).length, 1);
  assert.equal((single.match(/max-\[359px\]:text-\[10px\]/g) ?? []).length, 1);
  // A 320 a caixa tem 232 px: um mínimo fixo de 236 px passaria 4 px dela.
  assert.doesNotMatch(single, /min-w-\[236px\]/);
});

test("G985: com a lista na tela, a linha de espera só fala ao leitor de tela", () => {
  assert.match(view, /const shippingListShown = hasCEP && !localScreen && \(carriers\?\.length \?\? 0\) > 0;/);
  // A lista usa as mesmas condições: a linha some da tela só quando as opções estão lá.
  assert.match(view, /\{hasCEP &&\s*!localScreen &&\s*carriers\?\.map\(\(s\) => \{/);
  assert.match(
    view,
    /\{shippingWaits && \(\s*<p\s+data-espera-frete\s+role="status"\s+className=\{shippingListShown \? "sr-only" : "mb-3 text-sm text-brand-soft"\}\s*>\s*\{SHIPPING_PENDING_TEXT\[payment\]\}\s*<\/p>\s*\)\}/,
  );
  assert.equal((view.match(/data-espera-frete/g) ?? []).length, 1);
  // A barra e o resumo continuam mostrando o texto da espera.
  assert.match(view, /\{shippingWaits \? SHIPPING_PENDING_TEXT\[payment\] : barNote\}/);
  assert.match(view, /\{shippingWaits \? SHIPPING_PENDING_TEXT\[payment\] : methodNote\}/);
  // No 1º CEP não há frete marcado: a espera é o CALCULANDO FRETE... de sempre, na tela.
  assert.equal(shippingPending("ship", false, true), false);
  assert.match(view, /<p className="font-pixel text-\[9px\] text-brand-soft animate-blink">CALCULANDO FRETE\.\.\.<\/p>/);
});

test("pacote M-P de 1 carta: título e descrição de carta avulsa, nunca '1 cartas'", () => {
  const carta = (name, number, variant) => ({ game: "pokemon", gameLabel: "Pokémon", name, number, set: "M-P", variant, condition: "NM" });
  for (const item of [carta("Pikachu (1 carta)", "101", "JP"), carta("Pacote Pikachu", "101-101", "JP"), carta("Pikachu", "101", "Foil (1 carta) JP")]) {
    const title = cardTitle(item);
    const description = cardDescription(item);
    assert.doesNotMatch(title, /pacote com|cartas/, title);
    assert.match(title, / japonesa – Promo M-P/, title);
    assert.doesNotMatch(description, /pacote com|1 cartas|cartas promocionais/, description);
    assert.match(description, /, carta japonesa de Pokémon, coleção M-P Promotional Cards \(M-P\),/, description);
  }
});
