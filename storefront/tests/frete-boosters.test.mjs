import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import "./hooks.mjs";

// Lote 157, parte 2: a regra dos 3 boosters que o servidor manda no lote 156
// (freeShippingSKU e freeShippingQty em /api/storefront).
const SKU = "sealed|pokemon|booster coleção de 30 anos japonês|||";
const KIT3 = "kit|booster-30-anos|3";
const produto = (sku, name, askBRL, extra = {}) => ({
  sku, slug: name.toLowerCase().replace(/\W+/g, "-"), game: "pokemon", gameLabel: "Pokémon", kind: "sealed",
  number: "", name, set: "SEALED", qty: 10, imageURL: "https://exemplo.test/x.jpg", askBRL, askUSD: 0, cardBRL: askBRL * 1.1, ...extra,
});
const itens = [produto(SKU, "Booster Coleção de 30 Anos Japonês", 45), produto("sealed|pokemon|outro|||", "Outro Booster", 30)];
const kits = [{ sku: KIT3, baseSKU: SKU, units: 3, askBRL: 130 }];
process.env.STOREFRONT_API = "https://api.exemplo.test";
globalThis.fetch = async () =>
  new Response(
    JSON.stringify({ fxRate: 5, count: itens.length, soldOut: [], kits, freeShippingMinBRL: 600, freeShippingSKU: SKU, freeShippingQty: 3, items: itens }),
    { headers: { "content-type": "application/json" } },
  );

const regra = await import("../lib/free-shipping.ts");
const { loadCatalog, parseBoosterRule } = await import("../lib/catalog.ts");
const { sealedShipping } = await import("../lib/sealed-faq.ts");
const { buildFeed } = await import("../lib/feed.ts");
const robosCompleto = await import("../app/llms-full.txt/route.ts");

test("sem os dois campos do servidor, não há regra e o site não diz nada", () => {
  assert.equal(parseBoosterRule(undefined, undefined), null);
  assert.equal(parseBoosterRule(SKU, undefined), null);
  assert.equal(parseBoosterRule("", 3), null);
  assert.equal(parseBoosterRule(SKU, 0), null);
  assert.equal(parseBoosterRule(SKU, 2.5), null);
  assert.deepEqual(parseBoosterRule(SKU, 3), { sku: SKU, qty: 3 });
  assert.equal(regra.boosterDealFor(null, [{ sku: SKU, name: "B" }]), null);
  // Booster fora do estoque: nada aparece.
  assert.equal(regra.boosterDealFor({ sku: SKU, qty: 3 }, [{ sku: "outro", name: "O" }]), null);
  assert.deepEqual(regra.cartBoosterState(null, [{ sku: SKU, qty: 2 }]), { state: "none" });
});

test("o catálogo lê os campos e o kit conta as unidades, como o servidor", async () => {
  const { freeShippingBooster, sealed } = await loadCatalog();
  assert.deepEqual(freeShippingBooster, { sku: SKU, qty: 3 });
  const deal = regra.boosterDealFor(freeShippingBooster, sealed);
  assert.deepEqual(deal, { sku: SKU, qty: 3, name: "Booster Coleção de 30 Anos Japonês", kitUnits: { [KIT3]: 3 } });
  const conta = (lines) => regra.cartBoosterState(deal, lines);
  assert.deepEqual(conta([]), { state: "none" });
  assert.deepEqual(conta([{ sku: "sealed|pokemon|outro|||", qty: 5 }]), { state: "none" });
  assert.deepEqual(conta([{ sku: SKU, qty: 1 }]), { state: "missing", missing: 2 });
  assert.deepEqual(conta([{ sku: SKU, qty: 2 }]), { state: "missing", missing: 1 });
  assert.deepEqual(conta([{ sku: SKU, qty: 3 }]), { state: "free" });
  assert.deepEqual(conta([{ sku: KIT3, qty: 1 }]), { state: "free" });
  assert.deepEqual(conta([{ sku: KIT3, qty: 1 }, { sku: SKU, qty: 1 }]), { state: "free" });
});

test("os textos combinados com o CEO, sem transportadora pelo nome", () => {
  assert.equal(regra.boosterDealHeadline(3), "Leve 3 boosters e o frete é grátis");
  assert.equal(regra.boosterMissingNote(1), "Falta 1 booster para o frete grátis");
  assert.equal(regra.boosterMissingNote(2), "Faltam 2 boosters para o frete grátis");
  const faq = sealedShipping(600, 4500, 3).a;
  assert.match(faq, /Leve 3 boosters e o frete é grátis na opção mais barata: vale com 3 deste booster, avulsos ou em kit\./);
  assert.doesNotMatch(sealedShipping(600, 4500).a, /booster/);
  for (const f of ["lib/free-shipping.ts", "components/cart/CartView.tsx", "components/product/FreeShippingNote.tsx", "app/frete/page.tsx"]) {
    const tela = readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
    assert.doesNotMatch(tela, /Mini Envios|PAC grátis|—/, f);
  }
});

test("o carrinho mostra o aviso no resumo, antes do CEP", () => {
  const tela = readFileSync(new URL("../components/cart/CartView.tsx", import.meta.url), "utf8");
  const aviso = tela.indexOf("<FreeShippingProgress");
  assert.ok(aviso > 0 && aviso < tela.indexOf("você vê o preço e o prazo na primeira etapa, pelo CEP"));
  assert.match(tela, /boosterMissingNote\(missing\)/);
});

test("o booster sozinho não sai como frete grátis no feed", async () => {
  const feed = await buildFeed();
  const booster = feed.find((i) => i.id === SKU || i.link?.includes("booster-cole"));
  assert.ok(booster, "o booster está no feed");
  assert.equal(Boolean(booster.freeShipping), false);
});

test("/frete e o texto para robôs citam a regra dos boosters ao lado da de R$ 600", async () => {
  const completo = await (await robosCompleto.GET()).text();
  assert.match(completo, /Frete grátis com boosters: 3 unidades de Booster Coleção de 30 Anos Japonês, avulsas ou em kit, dão frete grátis na opção mais barata para o seu CEP/);
  assert.match(completo, /Frete grátis para todo o Brasil em compras a partir de R\$ 600 em produtos/);
  const pagina = readFileSync(new URL("../app/frete/page.tsx", import.meta.url), "utf8");
  assert.match(pagina, /boosterDealSentence\(booster\)/);
});
