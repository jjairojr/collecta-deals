import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import "./hooks.mjs";

// Lote 180: o pop-up de saída puxa o produto avulso para 6 unidades. Preço, total e mínimo do frete
// grátis saem do catálogo e do servidor; os valores daqui são de exemplo (R$ 55,90 no Pix, mínimo 299).
const { popupPack, popupProduct, POPUP_PACK } = await import("../lib/vitrine.ts");
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

const SKU = "sealed|pokemon|booster coleção de 30 anos japonês|||";
const booster = (qty, extra = {}) => ({
  kind: "sealed",
  slug: "pokemon-30th-booster-jp",
  sku: SKU,
  name: "Booster coleção de 30 Anos Japonês",
  set: "30 Anos",
  price: 5590,
  cardPrice: 6149,
  qty,
  imageURL: "https://exemplo/booster.webp",
  ...extra,
});
const catalogo = (item, min = 299) => ({
  singles: [],
  sealed: item.kind === "sealed" ? [item] : [],
  accessories: [],
  freeShippingMinBRL: min,
});
const POPUP = { sku: SKU, title: "Título do painel", text: "Texto do painel" };

test("180.1: estoque de 6 ou mais, o botão põe 6 e o total é 6 × Pix do catálogo", () => {
  const p = popupProduct(catalogo(booster(550)), POPUP);
  assert.equal(POPUP_PACK, 6);
  assert.deepEqual(p.pack, { qty: 6, totalPix: 6 * 5590, freeShipping: true });
  assert.equal(p.pack.totalPix, 33540);
  // O preço por unidade não muda: o pop-up só soma.
  assert.equal(p.line.price, 5590);
  assert.equal(p.line.cardPrice, 6149);
  // Título e texto saem do dado do painel.
  assert.equal(p.title, "Título do painel");
  assert.equal(p.text, "Texto do painel");
});

test("180.2: sem frete grátis quando 6 × Pix fica abaixo do mínimo do servidor", () => {
  // 6 × 55,90 = 335,40: com mínimo 400 não há pacote nem frase de frete.
  assert.equal(popupProduct(catalogo(booster(550), 400), POPUP).pack, undefined);
  // Sem mínimo do servidor (0), também não.
  assert.equal(popupProduct(catalogo(booster(550), 0), POPUP).pack, undefined);
  // No limite exato, vale (a mesma regra do carrinho: a partir do mínimo).
  assert.equal(popupProduct(catalogo(booster(550), 335.4), POPUP).pack.freeShipping, true);
});

test("180.3: estoque de 2 a 5 põe o que houver, sem prometer frete grátis", () => {
  for (const qty of [2, 3, 4, 5]) {
    const p = popupProduct(catalogo(booster(qty)), POPUP);
    assert.deepEqual(p.pack, { qty, totalPix: qty * 5590, freeShipping: false }, `estoque ${qty}`);
  }
});

test("180.4: estoque 1, carta, kit ou preço zerado: o pop-up segue de 1 unidade, como hoje", () => {
  assert.equal(popupProduct(catalogo(booster(1)), POPUP).pack, undefined);
  const carta = { slug: "c", sku: "c", kind: "single", name: "Carta", price: 9000, stock: 10 };
  assert.equal(popupPack(carta, 299), null);
  assert.equal(popupPack({ ...carta, kind: "sealed", price: 0 }, 299), null);
  // Kit: o pop-up de kit não recebe pacote.
  const comKit = booster(550, {
    kits: [{ sku: "kit6", units: 6, price: 33540, cardPrice: 36894 }],
  });
  const kit = popupProduct(catalogo(comKit), { ...POPUP, sku: "kit6" });
  assert.ok(kit, "kit segue no pop-up");
  assert.equal(kit.pack, undefined);
  // Sem estoque, sem pop-up.
  assert.equal(popupProduct(catalogo(booster(0)), POPUP), null);
});

test("180.5: o pop-up mostra a conta, o frete pela regra e os três botões", () => {
  const src = le("components/promo/ExitPopup.tsx");
  // Conta: n × preço = total, com o total em destaque, tudo do catálogo.
  assert.match(
    src,
    /\{pack\.qty\} × \{brl\(product\.line\.price\)\} = <strong className="text-white">\{brl\(pack\.totalPix\)\}<\/strong>/,
  );
  // Frete grátis só com pack.freeShipping, na frase única do site.
  assert.match(src, /\{pack\.freeShipping && \(\s*<p className="mt-1 text-\[13px\] font-bold text-brand">✓ Frete grátis \{FREE_OPTION\}<\/p>/);
  // Principal põe pack.qty, com o número no texto; secundário põe 1; "Agora não" fica.
  assert.match(src, /onClick=\{\(\) => addToCart\(pack\?\.qty \?\? 1\)\}/);
  assert.match(src, /pixelText\(pack \? `Adicionar \$\{pack\.qty\} ao carrinho` : "Adicionar ao carrinho"\)/);
  assert.match(src, /onClick=\{\(\) => addToCart\(1\)\}[\s\S]{0,140}ou só 1 unidade/);
  assert.match(src, /pixelText\("Agora não"\)/);
  // Nenhum valor escrito à mão: nem preço, nem total, nem mínimo.
  assert.doesNotMatch(src, /R\$\s?\d|55,90|335,40|\b299\b/);
});

test("180.6: medição com a quantidade certa", () => {
  const src = le("components/promo/ExitPopup.tsx");
  assert.match(src, /trackViewPromotion\(promo, \[cartLineItem\(\{ \.\.\.product\.line, qty: product\.pack\?\.qty \?\? 1 \}\)\]\)/);
  assert.match(src, /const chosen = qty === 1 \? item : cartLineItem\(\{ \.\.\.product\.line, qty \}\);/);
  assert.match(src, /const added = add\(product\.line, qty\);\s*trackSelectPromotion\(promo, \[chosen\]\);/);
  assert.match(src, /if \(added > 0\) \{\s*trackAddToCartFrom\(chosen, LIST_NAME\);/);
});
