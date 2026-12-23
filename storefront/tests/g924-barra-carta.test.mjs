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
  assert.match(carta, /<button\s+ref=\{addButton\}\s+type="button"\s+onClick=\{\(\) => addToCart\(\)\}\s+disabled=\{room === 0\}/);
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
  // Com a #361 (G507), a barra segue a regra do ADICIONAR da página; o resto é o texto de antes.
  assert.match(b, /aria-label=\{room === 0 \? "Todas no carrinho" : "Adicionar ao carrinho"\}/);
  assert.match(b, /\{room === 0 \? ALL_IN_CART : "ADICIONAR"\}/);
  assert.match(b, /className=\{`\$\{BUY_BAR_BUTTON\} /);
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

test("com tudo no carrinho, a barra segue o ADICIONAR da página: desligada, TODAS NO CARRINHO e o mesmo rótulo", () => {
  const b = barras[0];
  const i = carta.indexOf("ref={addButton}");
  const pagina = carta.slice(carta.lastIndexOf("<button", i), carta.indexOf("</button>", i));
  // Mesma condição nos dois botões: room === 0 desliga, troca o texto e o rótulo.
  for (const botao of [pagina, b]) {
    assert.match(botao, /disabled=\{room === 0\}/);
    assert.match(botao, /aria-label=\{room === 0 \? "Todas no carrinho" : "Adicionar ao carrinho"\}/);
    assert.match(botao, /room === 0 \? \(?\s*ALL_IN_CART/);
    assert.match(botao, /disabled:cursor-not-allowed disabled:opacity-60/);
    assert.equal(botao.match(/aria-label=/g).length, 1);
  }
  assert.match(b, /className=\{`\$\{BUY_BAR_BUTTON\} disabled:cursor-not-allowed disabled:opacity-60`\}/);
  // O selado não muda: o BUY_BAR_BUTTON segue sem o desligado.
  assert.doesNotMatch(barra, /disabled:/);
});

test("o room da barra é o da página: o teto de 99 por compra conta (O1 da QA)", async () => {
  const { roomLeft, ALL_IN_CART } = await import("../lib/cart-notice.ts");
  assert.equal(ALL_IN_CART, "TODAS NO CARRINHO");
  assert.equal(roomLeft(150, 99), 0);
  assert.equal(roomLeft(150, 98), 1);
  assert.equal(roomLeft(4, 4), 0);
  assert.equal(roomLeft(4, 1), 3);
  assert.equal(roomLeft(2, 5), 0);
  assert.match(carta, /const room = roomLeft\(item\.qty, inCart\);/);
  assert.equal((carta.match(/const room = /g) ?? []).length, 1);
});
