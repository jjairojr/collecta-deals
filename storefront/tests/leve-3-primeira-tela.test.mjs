import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import "./hooks.mjs";

// Lote 162, item 1 (G520/I2): a oferta dos boosters na primeira tela da página
// e na própria linha do carrinho, com um toque que escolhe a quantidade.
const regra = await import("../lib/free-shipping.ts");

const SKU = "sealed|pokemon|booster coleção de 30 anos japonês|||";
const KIT3 = "kit|booster-30-anos|3";
const deal = { sku: SKU, qty: 3, name: "Booster Coleção de 30 Anos Japonês", kitUnits: { [KIT3]: 3 } };
const ler = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("página: o banner só aparece quando a regra vale para o que se escolhe", () => {
  assert.deepEqual(regra.pageBoosterOffer(0, null, 10, 1), { kind: "none" });
  assert.deepEqual(regra.pageBoosterOffer(3, null, 10, 1), { kind: "pick", done: false });
  assert.deepEqual(regra.pageBoosterOffer(3, null, 10, 2), { kind: "pick", done: false });
  assert.deepEqual(regra.pageBoosterOffer(3, null, 10, 3), { kind: "pick", done: true });
  // Estoque abaixo da regra: não oferece o que não dá para levar.
  assert.deepEqual(regra.pageBoosterOffer(3, null, 2, 1), { kind: "none" });
  // Kit que já fecha a regra diz que o frete é grátis; kit menor não diz nada.
  assert.deepEqual(regra.pageBoosterOffer(3, 3, 1, 1), { kind: "kit" });
  assert.deepEqual(regra.pageBoosterOffer(3, 2, 5, 1), { kind: "none" });
  // A quantidade vem do servidor, não de um 3 fixo.
  assert.equal(regra.boosterBannerHeadline(4), "Leve 4 e o frete é grátis");
  assert.equal(regra.boosterMoreNote(2), "Mais 2 e o frete é grátis");
});

test("carrinho: a linha do booster diz quanto falta e o botão leva até a regra", () => {
  const um = [{ sku: SKU, qty: 1 }];
  assert.deepEqual(regra.cartLineBoosterNote(deal, um, um[0], 10, 600, 4500), { kind: "more", missing: 2, to: 3 });
  const dois = [{ sku: SKU, qty: 2 }];
  assert.deepEqual(regra.cartLineBoosterNote(deal, dois, dois[0], 10, 600, 9000), { kind: "more", missing: 1, to: 3 });
  const tres = [{ sku: SKU, qty: 3 }];
  assert.deepEqual(regra.cartLineBoosterNote(deal, tres, tres[0], 10, 600, 13500), { kind: "free" });
  // O botão nunca passa do estoque: sem como chegar, a linha fica quieta.
  assert.equal(regra.cartLineBoosterNote(deal, um, um[0], 2, 600, 4500), null);
  assert.deepEqual(regra.cartLineBoosterNote(deal, um, um[0], 3, 600, 4500), { kind: "more", missing: 2, to: 3 });
});

test("carrinho: kit, outros produtos e frete grátis por valor", () => {
  const kit = [{ sku: KIT3, qty: 1 }];
  assert.deepEqual(regra.cartLineBoosterNote(deal, kit, kit[0], 5, 600, 13000), { kind: "free" });
  const outro = [{ sku: "sealed|pokemon|outro|||", qty: 1 }, { sku: SKU, qty: 1 }];
  assert.equal(regra.cartLineBoosterNote(deal, outro, outro[0], 10, 600, 7500), null);
  // Já passou do valor mínimo: o aviso do resumo basta, a linha não repete.
  const muitos = [{ sku: SKU, qty: 1 }, { sku: "sealed|pokemon|caro|||", qty: 1 }];
  assert.equal(regra.cartLineBoosterNote(deal, muitos, muitos[0], 10, 600, 70000), null);
  // Sem regra do servidor: nada.
  assert.equal(regra.cartLineBoosterNote(null, kit, kit[0], 5, 600, 13000), null);
});

test("página: o banner fica antes do aviso de frete e QUERO só muda o seletor", () => {
  const tela = ler("components/product/SealedDetailView.tsx");
  const banner = tela.indexOf("boosterBannerHeadline(boosterQty)");
  const aviso = tela.indexOf("<FreeShippingNote");
  assert.ok(banner > 0 && aviso > banner, "banner antes do aviso de frete");
  assert.match(tela, /onClick=\{\(\) => setQty\(boosterQty\)\}/);
  assert.match(tela, /QUERO \{boosterQty\}/);
  assert.doesNotMatch(tela, /QUERO 3|Leve 3 e/);
  // Regra 12: sem travessão no texto novo (comentários antigos do arquivo têm).
  const bloco = tela.slice(tela.indexOf("G520 (lote 162)"), aviso);
  assert.doesNotMatch(bloco, /—/);
});

test("carrinho: o botão + muda a quantidade da própria linha", () => {
  const tela = ler("components/cart/CartView.tsx");
  assert.match(tela, /cartLineBoosterNote\(boosterDeal, lines, l, lineCap\(l\.stock\), freeShippingMinBRL, total\)/);
  assert.match(tela, /onMore=\{\(to\) => setQty\(l, to\)\}/);
  assert.match(tela, /✓ Frete grátis liberado/);
  const bloco = tela.slice(tela.indexOf("function BoosterLineNote"), tela.indexOf("function BoosterProgress"));
  assert.ok(bloco.length > 0);
  assert.doesNotMatch(bloco, /—/);
});
