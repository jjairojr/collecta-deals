import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import "./hooks.mjs";

// Lote 167 (Designer, 13/12, "checkout no celular com o frete grátis sem teto"): G532 a G536.
// Nada muda preço nem regra: só o que o checkout diz e qual cotação cada card lê.
const regra = await import("../lib/free-shipping.ts");
const checkout = await import("../lib/checkout.ts");
const { brlTogether, brl } = await import("../lib/format.ts");
const tela = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8");
const pagina = readFileSync(new URL("../app/checkout/page.tsx", import.meta.url), "utf8");
const passos = readFileSync(new URL("../components/checkout/steps.tsx", import.meta.url), "utf8");
const NENHUM = { state: "none" };

test("G532: a linha da Entrega faz a mesma conta do carrinho", () => {
  assert.deepEqual(regra.checkoutMissingFreeShipping(300, 29999, NENHUM, false), { verb: "Faltam", amount: "R$ 0,01", pix: true });
  assert.deepEqual(regra.checkoutMissingFreeShipping(300, 13469, NENHUM, false), { verb: "Faltam", amount: "R$ 165,31", pix: true });
  // Grátis, sem mínimo no servidor, ou o carrinho mostra o aviso do envelope: sem linha.
  assert.equal(regra.checkoutMissingFreeShipping(300, 30000, NENHUM, false), null);
  assert.equal(regra.checkoutMissingFreeShipping(300, 900000, NENHUM, false), null);
  assert.equal(regra.checkoutMissingFreeShipping(0, 29999, NENHUM, false), null);
  assert.equal(regra.checkoutMissingFreeShipping(300, 2000, NENHUM, true), null);
  // Com o booster da outra regra, conta boosters, sem "no Pix".
  assert.deepEqual(regra.checkoutMissingFreeShipping(300, 5000, { state: "missing", missing: 2 }, false), {
    verb: "Faltam",
    amount: "2 boosters",
    pix: false,
  });
  assert.equal(regra.checkoutMissingFreeShipping(300, 5000, { state: "free" }, false), null);
});

test("G532: a linha fica embaixo de ESCOLHA COMO RECEBER, com link de 44px para o carrinho", () => {
  const i = tela.indexOf("ESCOLHA COMO RECEBER");
  const linha = tela.slice(i, tela.indexOf("</>", i));
  assert.match(linha, /data-linha-frete-entrega className="-mt-1 mb-2 text-\[13px\] leading-snug text-\[#c9c9d1\]"/);
  assert.match(linha, /\{missingFree\.verb\} <span className="whitespace-nowrap font-bold text-brand">\{missingFree\.amount\}<\/span>/);
  assert.match(linha, /\{missingFree\.pix \? " no Pix" : ""\} para o frete grátis\./);
  // 44px de toque sem abrir espaço entre as linhas do texto (padding e margem negativa iguais).
  assert.match(linha, /href="\/carrinho"\s+className="-my-\[13px\] inline-block whitespace-nowrap py-\[13px\][^"]*"\s*>\s*Voltar ao carrinho/);
  assert.match(pagina, /freeShippingMinBRL: c\.freeShippingMinBRL,\s+boosterDeal: boosterDealFor\(c\.freeShippingBooster, c\.sealed\)/);
  assert.match(pagina, /freeShippingMinBRL: 0, boosterDeal: null/);
});

test("G533: a linha do cartão só quando o Pix fica abaixo e o cartão não", () => {
  assert.equal(regra.CARD_COUNTS_PIX, "O frete grátis conta o preço no Pix.");
  assert.equal(regra.cardMissesFreeShipping(300, 29999, 32998, NENHUM), true);
  assert.equal(regra.cardMissesFreeShipping(300, 30339, 33372, NENHUM), false);
  assert.equal(regra.cardMissesFreeShipping(300, 20000, 22000, NENHUM), false);
  assert.equal(regra.cardMissesFreeShipping(0, 29999, 32998, NENHUM), false);
  assert.equal(regra.cardMissesFreeShipping(300, 29999, 32998, { state: "free" }), false);
  assert.match(tela, /\.\.\.\(cardCountsPix \? \[CARD_COUNTS_PIX\] : \[\]\)/);
});

test("G534: cada card lê a cotação da sua forma; sem ela, só os itens e \"+ frete\"", () => {
  const pix = [{ serviceID: 3, priceBRL: 30.72 }, { serviceID: 1, priceBRL: 41 }];
  const cartao = [{ serviceID: 3, priceBRL: 30.97 }];
  assert.equal(checkout.serviceCents(3, pix), 3072);
  assert.equal(checkout.serviceCents(3, cartao), 3097);
  assert.equal(checkout.serviceCents(1, cartao), null);
  assert.equal(checkout.serviceCents(3, undefined), null);
  assert.equal(checkout.serviceCents(null, pix), null);
  assert.notEqual(checkout.quoteKey("01310100", [{ sku: "a", qty: 1 }]), checkout.quoteKey("01310100", [{ sku: "a", qty: 2 }]));
  // O total de um card nunca soma o frete da cotação atual: cada forma, a sua cotação.
  const total = tela.slice(tela.indexOf("const shippingFor ="), tela.indexOf("// Lote 167 (G532, G533)"));
  assert.match(total, /const q = methodQuotes\[m\];\s+return q && q\.key === currentQuoteKey \? serviceCents\(carrierID, q\.carriers\) : null;/);
  assert.match(total, /return Math\.max\(items \+ shipping - off, 0\);/);
  assert.doesNotMatch(total, /items \+ shippingCents/);
  assert.match(tela, /price=\{brl\(totalFor\("pix"\) \?\? itemsFor\("pix"\)\)\}\s+priceNote=\{totalFor\("pix"\) === null \? "\+ frete" : undefined\}/);
  assert.match(tela, /price=\{brl\(totalFor\("card"\) \?\? itemsFor\("card"\)\)\}\s+priceNote=\{totalFor\("card"\) === null \? "\+ frete" : undefined\}/);
  // A cotação da outra forma: só no Pagamento, com envio, uma vez por forma, CEP e carrinho, sem repetir.
  assert.match(tela, /if \(step !== STEP_PAYMENT \|\| mode !== "ship" \|\| !currentQuoteKey \|\| payloadLines\.length === 0 \|\| otherQuoted\)/);
  assert.match(tela, /quote\(cepDigits, payloadLines, otherMethod, \[\]\)/);
  assert.match(passos, /\{priceNote && <span className=\{`text-xs \$\{selected \? "text-white\/90" : "text-muted"\}`\}>\{priceNote\}<\/span>\}/);
});

test("G535: a nota da barra cabe a 360 e a lista da barra mostra o frete", () => {
  assert.equal(checkout.checkoutBarNote("pix", 6, true, true), "no Pix · frete grátis");
  assert.equal(checkout.checkoutBarNote("pix", 6, true, false), "no Pix");
  assert.equal(checkout.checkoutBarNote("card", 6, true, true), "cartão em 6x sem juros");
  assert.equal(checkout.checkoutBarNote("card", 6, false, false), "cartão em até 6x");
  for (const n of ["no Pix · frete grátis", "cartão em 6x sem juros"]) {
    assert.ok(n.length <= 23, n);
  }
  assert.match(tela, /checkoutBarNote\(payment, installments, INTEREST_FREE, mode === "ship" && !!chosen && shippingCents === 0\)/);
  assert.match(tela, /<li data-barra-frete className="flex items-start justify-between gap-3">\s*<span className="min-w-0 text-white">\{shippingLabel\(mode, chosen, joinOrder\)\}<\/span>\s*<span className="shrink-0 font-pixel text-\[10px\] text-white">\s*\{\/\* Pixel font has no accents[^}]*\*\/\}\s*\{shippingCents === 0 \? "GRATIS" : brl\(shippingCents\)\}/);
  // A nota do Resumo, no computador, fica como era.
  assert.match(tela, /<p className="mt-2 text-xs text-muted">\{methodNote\}<\/p>/);
});

test("G536: R$ colado no número só nos cards de pagamento; brl() do site não muda", () => {
  assert.equal(brlTogether(29999), "R$\u00a0299,99");
  assert.equal(brl(29999), "R$ 299,99");
  assert.equal(brlTogether(900000), "R$\u00a09.000,00");
  const linhas = tela.slice(tela.indexOf("function moneyLines("), tela.indexOf("function shippingLabel("));
  assert.match(linhas, /<span key="itens" className="whitespace-nowrap">itens \{brlTogether\(itemsCents\)\}<\/span>/);
  assert.match(linhas, /<span key="frete" className="whitespace-nowrap">\s*\+ frete \{shipping === 0 \? "grátis" : brlTogether\(shipping\)\}/);
  assert.match(tela, /<span className="whitespace-nowrap">\{brlTogether\(Math\.round\(totalFor\("card"\)! \/ installments\)\)\}<\/span>/);
});
