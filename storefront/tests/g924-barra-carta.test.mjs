import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./hooks.mjs";

// G924: a carta avulsa usa a barra fixa do selado no celular.
const ler = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const carta = ler("components/product/SingleDetailView.tsx");
const barra = ler("components/product/BuyBar.tsx");
const barras = carta.match(/<BuyBar[\s\S]*?<\/BuyBar>/g) ?? [];

test("a carta tem uma barra só, a do selado, só no celular", () => {
  assert.equal(barras.length, 1);
  assert.match(carta, /import BuyBar, \{ BUY_BAR_BUTTON \} from "@\/components\/product\/BuyBar";/);
  assert.match(barra, /className="barra-fixa fixed [^"]*\blg:hidden"/);
});

test("aparece quando o ADICIONAR da página sai da tela, e some com ele à vista", () => {
  assert.match(carta, /const barOpen = useOutOfView\(addButton, `\$\{item\.slug\}:\$\{soldOut\}`\) && !soldOut;/);
  // o botão medido é o ADICIONAR da página
  assert.match(carta, /<button\s+ref=\{addButton\}\s+type="button"\s+onClick=\{\(\) => addToCart\(\)\}\s+aria-label="Adicionar ao carrinho"/);
  assert.match(carta, /\{barOpen && \(\s*<BuyBar/);
  assert.match(ler("lib/use-out-of-view.ts"), /intersectionRatio < SEEN/);
});

test("esgotada fica sem barra, também quando acaba no toque", () => {
  assert.match(carta, /const soldOut = item\.soldOut \|\| gone;/);
  assert.match(carta, /&& !soldOut;/);
  assert.doesNotMatch(barras[0], /Esgotado|restockURL|PERGUNTAR/);
});

test("conteúdo: nome, o preço da página com no Pix, e ADICIONAR, sem texto novo", () => {
  const b = barras[0];
  assert.match(b, /title=\{item\.name\}/);
  assert.match(b, /price=\{brl\(item\.price\)\}/);
  assert.match(b, /priceNote=\{item\.cardPrice !== undefined \? "no Pix" : undefined\}/);
  assert.match(b, /aria-label="Adicionar ao carrinho"/);
  assert.match(b, />\s*ADICIONAR\s*</);
  assert.match(b, /className=\{BUY_BAR_BUTTON\}/);
  assert.doesNotMatch(b, /COMPRAR AGORA|buyNow/);
});

test("o toque é o mesmo da página: confere o estoque e põe a quantidade escolhida", () => {
  assert.match(carta, /const BAR_LIST = "barra_carta";/);
  assert.match(barras[0], /onClick=\{\(\) => addToCart\(BAR_LIST\)\}/);
  const fn = carta.match(/const addToCart = async \(origin\?: string\) => \{[\s\S]*?\n  \};/)[0];
  assert.match(fn, /await checkStock\(\)/);
  assert.match(fn, /addMain\(origin, left\)/);
  // a quantidade é a do Stepper, e só o da barra leva a marca
  assert.match(carta, /\(origin === BUY_NOW_LIST \? ensure : add\)\(line, qty\)/);
  assert.match(carta, /trackAddToCart\(singleItem\(item, added\), origin\)/);
});

test("a 320, nome longo corta com reticências e o botão não sai da tela", () => {
  assert.match(barra, /<div className="min-w-0 flex-1">/);
  assert.match(barra, /<div className="truncate [^"]*">\{title\}<\/div>/);
  assert.match(barra, /mt-0\.5 whitespace-nowrap text-white/);
  assert.match(barra, /BUY_BAR_BUTTON =\s+"flex min-h-\[48px\] shrink-0 /);
});
