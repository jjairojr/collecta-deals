import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./hooks.mjs";

const ler = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const selado = ler("components/product/SealedDetailView.tsx");
const carta = ler("components/product/SingleDetailView.tsx");
const toast = ler("components/cart/CartToast.tsx");
const checkout = ler("components/checkout/CheckoutView.tsx");

test("COMPRAR AGORA fica logo abaixo do ADICIONAR, no bloco que o esgotado troca pelo PERGUNTAR", () => {
  const s = (t) => selado.indexOf(t);
  assert.ok(s("<SoldOutBox") < s('{preorder ? "GARANTIR" : "ADICIONAR"}'));
  assert.ok(s('{preorder ? "GARANTIR" : "ADICIONAR"}') < s("COMPRAR AGORA\n"));
  assert.ok(s("COMPRAR AGORA\n") < s("{/* Specs */}"));
  // Na pré-venda, o de cima diz GARANTIR e o de baixo também diz COMPRAR AGORA (CEO, 11/12).
  assert.doesNotMatch(selado, /GARANTIR AGORA/);
  const c = (t) => carta.indexOf(t);
  // G389: o esgotado vale também quando a conferência do toque viu 0.
  assert.match(carta, /const soldOut = item\.soldOut \|\| gone;/);
  assert.ok(c("{soldOut ? (") >= 0);
  assert.ok(c("{soldOut ? (") < c('aria-label="Adicionar ao carrinho"'));
  assert.ok(c('aria-label="Adicionar ao carrinho"') < c("COMPRAR AGORA\n"));
  assert.ok(c("COMPRAR AGORA\n") < c("{/* Seller bar */}"));
  // A barra fixa do celular continua só com o ADICIONAR no selado sem kits. G1129: com kits,
  // o botão da barra é o COMPRAR AGORA (o resto em g1129-comprar-agora-na-barra.test.mjs).
  const barra = selado.match(/<BuyBar[\s\S]*<\/BuyBar>/g).join("");
  assert.match(selado, /const barBuyNow = kits\.length > 0 && !preorder;/);
  assert.equal(barra.match(/AGORA/g).length, 1);
  assert.match(
    barra,
    /\{barBuyNow \? \(\s*<button[^>]*onClick=\{\(\) => buyNow\(BAR_BUY_NOW_LIST\)\}[^>]*>\s*COMPRAR AGORA\s*<\/button>\s*\) : \(\s*<button[^>]*onClick=\{\(\) => addToCart\(BAR_LIST\)\}[^>]*>\s*\{preorder \? "GARANTIR" : "ADICIONAR"\}\s*<\/button>\s*\)\}/,
  );
});

test("não apaga o carrinho e só então abre o checkout, uma vez", () => {
  // A carta confere o estoque antes (G389) e só segue com ok; o selado segue direto.
  for (const [nome, f, cond] of [
    ["selado", selado, "addToCart\\(list\\)"],
    ["carta", carta, "ok && addMain\\(BUY_NOW_LIST, left\\)"],
  ]) {
    const compra = f.match(/const buyNow = (?:async )?\((?:list: string = BUY_NOW_LIST)?\) => \{[\s\S]*?\n  \};/)[0];
    assert.match(compra, new RegExp(`if \\(${cond}\\) \\{\\s+going\\.current = true;\\s+router\\.push\\("/checkout"\\);`), nome);
    assert.match(compra, /if \(going\.current\) \{\s+return;/, nome);
    assert.doesNotMatch(compra, /clear|remove|setQty|trackBeginCheckout|trackAddToCart/, nome);
    assert.match(f, /return added > 0 \|\| (inCart\(line\)|lines\.some\(\(l\) => lineKey\(l\) === lineKey\(line\)\));/, nome);
  }
});

test("eventos: um AddToCart na página e o InitiateCheckout só no checkout, uma vez por carrinho", () => {
  assert.doesNotMatch(checkout, /trackAddToCart/);
  assert.match(checkout, /if \(!begun\.current && lines\.length > 0 && accountStatus !== "loading"\) \{\s+begun\.current = true;\s+trackBeginCheckout/);
  // selado: um para o kit, outro para a unidade, em ramos que se excluem
  assert.equal((selado.match(/trackAddToCart\(/g) ?? []).length, 2);
  assert.equal((carta.match(/trackAddToCart\(/g) ?? []).length, 1);
});

test("o aviso de item no carrinho não aparece no checkout", () => {
  assert.match(toast, /const pathname = usePathname\(\);/);
  assert.match(toast, /const onCheckout = pathname === "\/checkout";/);
  assert.match(toast, /const shown = visible && qty > 0 && !onCheckout \? lastAdded : null;/);
});

test("lote 111: COMPRAR AGORA usa ensure (maior quantidade), ADICIONAR segue somando", () => {
  assert.match(selado, /const put = isBuyNow\(origin\) \? ensure : add;/);
  assert.equal((selado.match(/= put\(line, qty\)/g) ?? []).length, 2);
  assert.match(carta, /\(origin === BUY_NOW_LIST \? ensure : add\)\(line, qty\)/);
});
