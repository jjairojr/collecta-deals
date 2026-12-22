import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ler = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");

test("G881: o aviso do carrinho tem um × de 44 px que fecha na hora, e o tempo não muda", () => {
  const toast = ler("components/cart/CartToast.tsx");
  const i = toast.indexOf('aria-label="Fechar aviso"');
  assert.ok(i > 0, "botão de fechar");
  const botao = toast.slice(toast.lastIndexOf("<button", i), toast.indexOf("</button>", i));
  assert.match(botao, /type="button"/);
  assert.match(botao, /\bh-11\b/);
  assert.match(botao, /\bw-11\b/);
  assert.match(botao, /setVisible\(false\)/);
  assert.match(botao, />\s*×\s*<\/span>\s*$/);
  // Fica no canto de cima do aviso, fora da linha do VER: a linha fica como era
  // (gap-3), e o "NO CARRINHO: N" não perde largura a 320.
  assert.match(botao, /className="absolute /);
  assert.match(toast, /<div className="sticker animate-rise relative /);
  const linha = toast.slice(toast.indexOf('<div className="flex items-center gap-3">'), toast.indexOf("VER\n"));
  assert.ok(linha.length > 0);
  assert.ok(i > toast.indexOf("VER\n"));
  assert.ok(i < toast.indexOf("{bar && ("));
  // O tempo do aviso fica igual: 7 s com a oferta, 2,6 s sem.
  assert.match(toast, /offer \? 7000 : 2600/);
  // Fechar não manda evento.
  assert.doesNotMatch(botao, /track[A-Z]/);
});

test("G882: na carta, o botão diz ADICIONAR no celular, como no selado; no computador segue AO CARRINHO", () => {
  const carta = ler("components/product/SingleDetailView.tsx");
  const i = carta.indexOf('aria-label="Adicionar ao carrinho"');
  assert.ok(i > 0);
  const botao = carta.slice(carta.lastIndexOf("<button", i), carta.indexOf("</button>", i));
  assert.match(botao, /ref=\{addButton\}/);
  // Lote 158 (G507): com tudo no carrinho, o mesmo botão diz TODAS NO CARRINHO.
  assert.match(botao, /\{room === 0 \? \(\s*ALL_IN_CART\s*\) : \(\s*<>\n\s*ADICIONAR\n\s*<span className="max-lg:hidden"> AO CARRINHO<\/span>\s*<\/>\s*\)\}\s*$/);
  assert.doesNotMatch(carta, /ADICIONAR AO CARRINHO/);
  // O mesmo padrão do selado e do acessório.
  const selado = ler("components/product/SealedDetailView.tsx");
  assert.match(selado, /<span className="max-lg:hidden">\{preorder \? " PRE-VENDA" : " AO CARRINHO"\}<\/span>/);
});

test("G883: o topo do carrinho diz só N ITENS (ou 1 ITEM), sem a ficha", () => {
  const carrinho = ler("components/cart/CartView.tsx");
  assert.match(carrinho, /\{count\} \{count === 1 \? "ITEM" : "ITENS"\}\n\s*<\/div>/);
  assert.doesNotMatch(carrinho, /FICHA/);
});
