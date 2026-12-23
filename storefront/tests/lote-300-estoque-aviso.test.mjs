// Lote 300 (G1001, Designer 23/12): a página da carta passa a usar o estoque que voltou
// na conferência do toque, não só no 0. Os 3 casos do Designer e o foco no botão.
import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const { pageStock, allInCartButton, roomLeft, alreadyInCartText, ALL_IN_CART } = await import(
  "../lib/cart-notice.ts"
);
const { LOW_STOCK, stockLabel } = await import("../lib/stock.ts");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const page = code(readFileSync(path.join(root, "components/product/SingleDetailView.tsx"), "utf8"));

// O que a página mostra com um estoque e o que já está no carrinho, pelas mesmas contas dela.
const tela = (stock, inCart, chosen = 1) => {
  const room = roomLeft(stock, inCart);
  return {
    selo: stock > 0 && stock <= LOW_STOCK ? stockLabel(stock) : null,
    seletor: room > 0 ? { valor: Math.max(1, Math.min(chosen, room)), max: room } : null,
    botao: room === 0 ? ALL_IN_CART : "ADICIONAR",
    linha: inCart > 0 ? alreadyInCartText(inCart) : null,
    room,
  };
};

test("o estoque visto no toque vale para a carta, maior ou menor; outra carta volta ao da página", () => {
  assert.equal(pageStock(null, "a", 4), 4);
  assert.equal(pageStock({ slug: "a", left: 1 }, "a", 4), 1);
  assert.equal(pageStock({ slug: "a", left: 6 }, "a", 4), 6);
  assert.equal(pageStock({ slug: "a", left: 0 }, "a", 4), 0);
  assert.equal(pageStock({ slug: "a", left: 1 }, "b", 4), 4);
});

test("caso 1: a página dizia 4, voltou 1 e já há 1 no carrinho", () => {
  const stock = pageStock({ slug: "a", left: 1 }, "a", 4);
  assert.deepEqual(tela(stock, 1), {
    selo: "RESTAM 1",
    seletor: null,
    botao: "TODAS NO CARRINHO",
    linha: "Já no carrinho: 1.",
    room: 0,
  });
  // Sem o foco no botão, desligado como hoje.
  assert.deepEqual(allInCartButton(0, false), { disabled: true });
  // Antes, com o 4 da página, o seletor ainda oferecia 3.
  assert.equal(tela(4, 1).room, 3);
});

test("caso 2: pediu 2, voltou 3 e entraram 2", () => {
  const stock = pageStock({ slug: "a", left: 3 }, "a", 4);
  assert.deepEqual(tela(stock, 2, 2), {
    selo: "RESTAM 3",
    seletor: { valor: 1, max: 1 },
    botao: "ADICIONAR",
    linha: "Já no carrinho: 2.",
    room: 1,
  });
  assert.deepEqual(allInCartButton(1, true), { disabled: false });
  assert.deepEqual(allInCartButton(1, false), { disabled: false });
});

test("caso 3: voltou mais do que a página dizia; acima de 3 o selo some", () => {
  const stock = pageStock({ slug: "a", left: 5 }, "a", 2);
  assert.equal(tela(2, 0).selo, "RESTAM 2");
  assert.equal(tela(stock, 0).selo, null);
  assert.equal(tela(stock, 0).room, 5);
  assert.equal(tela(pageStock({ slug: "a", left: 3 }, "a", 2), 0).selo, "RESTAM 3");
});

test("foco no botão: TODAS NO CARRINHO fica aria-disabled, sem disabled, e o toque não faz nada", () => {
  assert.deepEqual(allInCartButton(0, true), { disabled: false, "aria-disabled": true });
  const at = page.indexOf("ref={addButton}");
  const button = page.slice(at, page.indexOf("</button>", at));
  assert.match(button, /onClick=\{\(\) => room > 0 && addToCart\(\)\}/);
  assert.match(button, /onFocus=\{\(\) => setAddFocused\(true\)\}\s+onBlur=\{\(\) => setAddFocused\(false\)\}/);
  assert.match(button, /\{\.\.\.allInCartButton\(room, addFocused\)\}/);
  assert.doesNotMatch(button, /\bdisabled=\{/);
  // A mesma cara nos dois jeitos de desligar.
  assert.match(button, /disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-not-allowed aria-disabled:opacity-60/);
  assert.match(page, /const \[addFocused, setAddFocused\] = useState\(false\);/);
});

test("a página guarda o que voltou no toque e usa no selo, no seletor, no botão e na barra", () => {
  // Guarda qualquer número que voltou, antes de olhar o 0, e não pergunta de novo.
  assert.match(
    page,
    /const left = await stockNow\(item\.sku, qty\);\s+checking\.current = false;\s+if \(left !== null\) \{\s+setSeen\(\{ slug: item\.slug, left \}\);\s+\}\s+if \(left === 0\) \{\s+setGone\(true\);/,
  );
  assert.equal((page.match(/stockNow\(/g) ?? []).length, 1);
  assert.match(page, /const \[seen, setSeen\] = useState<SeenStock \| null>\(null\);/);
  assert.match(page, /const stock = pageStock\(seen, item\.slug, item\.qty\);\s+const room = roomLeft\(stock, inCart\);/);
  // O estoque da página só entra por pageStock.
  assert.equal((page.match(/item\.qty/g) ?? []).length, 1);
  assert.match(page, /\{!soldOut && stock > 0 && stock <= LOW_STOCK && \(\s*<Badge[^>]*>\s*\{stockLabel\(stock\)\}/);
  assert.match(page, /stock: left \?\? stock,/);
  // A barra de baixo segue o mesmo room.
  assert.match(page, /\{room === 0 \? \(\s*<Link href="\/carrinho" aria-label="Todas no carrinho\. Ver carrinho"/);
});
