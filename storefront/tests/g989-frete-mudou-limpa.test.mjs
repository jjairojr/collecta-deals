import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// G989 (CEO, msg 278e425f): depois de "O valor do frete mudou", a troca de Pix e Cartão não pode
// voltar ao frete que o servidor recusou, nem por uma cotação guardada nem por uma pré-cotação que
// ainda andava e chega depois.

const { readyQuote, quoteKey } = await import("../lib/checkout.ts");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const view = readFileSync(path.join(root, "components/checkout/CheckoutView.tsx"), "utf8");

const changedStart = view.indexOf('data.error === "shipping_changed" && data.services');
const changed = view.slice(changedStart, view.indexOf('data.error === "promo_changed"', changedStart));
const DEPS = "}, [joining, hasCEP, cepDigits, payloadLines, payment, quoteTries, cap]);";
const mainStart = view.lastIndexOf("useEffect(() => {", view.indexOf("quote(cepDigits, payloadLines, payment)"));
const main = view.slice(mainStart, view.indexOf(DEPS, mainStart));
const prefetch = view.slice(view.indexOf("const flight = `${otherMethod}|${currentQuoteKey}`;"), view.indexOf("}, [step, mode, currentQuoteKey"));

test("G989: o aviso de frete mudou tira as cotações guardadas dos dois métodos", () => {
  assert.ok(changedStart > 0);
  assert.match(
    changed,
    /setNotice\(shippingChangedNotice\(failed, found\.length, cepDigits\)\);\s*(?:\/\/[^\n]*\n\s*)*quotesGen\.current\+\+;\s*prefetching\.current\.clear\(\);\s*setMethodQuotes\(failed \? \{\} : \{ \[payment\]: \{ key: quoteKey\(cepDigits, payloadLines\), carriers: found \} \}\);\s*\}\s*else if/,
  );
  // Nada no aviso guarda a cotação antiga: o mapa é trocado inteiro, sem "...q".
  assert.doesNotMatch(changed, /setMethodQuotes\(\(q\)/);
  assert.match(view, /const quotesGen = useRef\(0\);/);
});

test("G989: o laço aviso, troca de método e criar de novo nunca volta ao frete velho", () => {
  const lines = [{ productID: 1, qty: 1 }];
  const key = quoteKey("74000000", lines);
  const oldPix = [{ serviceID: 1, priceBRL: 20 }];
  const oldCard = [{ serviceID: 1, priceBRL: 21 }];
  const newPix = [{ serviceID: 1, priceBRL: 35 }];
  // Antes do pedido: as duas cotações guardadas, com o frete que o servidor vai recusar.
  let quotes = { pix: { key, carriers: oldPix }, card: { key, carriers: oldCard } };
  // Criar o pedido no Pix: o servidor responde shipping_changed com a lista nova (o mesmo que a tela faz).
  const afterChanged = (failed, payment, found) => (failed ? {} : { [payment]: { key, carriers: found } });
  for (let round = 0; round < 3; round++) {
    quotes = afterChanged(false, "pix", newPix);
    // Pix → Cartão: sem cotação guardada, a tela cota de novo (nunca o oldCard).
    assert.equal(readyQuote(quotes.card, key, false), null);
    // Cartão → Pix: volta a lista nova do servidor, nunca a velha.
    assert.equal(readyQuote(quotes.pix, key, false), newPix);
    assert.notEqual(readyQuote(quotes.pix, key, false), oldPix);
  }
  // Transportadora fora do ar no aviso: nenhuma cotação fica, os dois métodos cotam de novo.
  quotes = afterChanged(true, "pix", []);
  assert.equal(readyQuote(quotes.pix, key, false), null);
  assert.equal(readyQuote(quotes.card, key, false), null);
});

test("G989: a pré-cotação que começou antes do aviso e chega depois não grava", () => {
  // A geração é lida antes de pedir, e conferida antes de gravar.
  assert.match(
    prefetch,
    /const gen = quotesGen\.current;\s*const ask = quote\(cepDigits, payloadLines, otherMethod\)/,
  );
  assert.match(
    prefetch,
    /\.then\(\(found\) => \{\s*if \(gen === quotesGen\.current\) \{\s*setMethodQuotes\(\(q\) => \(\{ \.\.\.q, \[otherMethod\]: \{ key: currentQuoteKey, carriers: found \} \}\)\);\s*\}\s*\}\)/,
  );
  // A velha, ao terminar, não apaga a pré-cotação nova do mesmo método e CEP.
  assert.match(
    prefetch,
    /\.finally\(\(\) => \{\s*if \(prefetching\.current\.get\(flight\) === ask\) \{\s*prefetching\.current\.delete\(flight\);\s*\}\s*\}\);/,
  );
});

test("G989: a cotação por CEP que esperava a pré-cotação velha também não grava, e a espera desliga", () => {
  assert.match(main, /const flight = retried \? undefined : prefetching\.current\.get\(`\$\{payment\}\|\$\{key\}`\);\s*const gen = quotesGen\.current;/);
  const thenAt = main.indexOf(".then((found) => {");
  const catchAt = main.indexOf(".catch((err: unknown) => {");
  const finallyAt = main.indexOf(".finally(() => {");
  assert.ok(thenAt > 0 && catchAt > thenAt && finallyAt > catchAt);
  assert.match(main.slice(thenAt, catchAt), /^\.then\(\(found\) => \{\s*if \(cancelled \|\| gen !== quotesGen\.current\) \{\s*return;\s*\}\s*setCarriers\(found\);/);
  assert.match(main.slice(catchAt, finallyAt), /^\.catch\(\(err: unknown\) => \{\s*if \(cancelled \|\| gen !== quotesGen\.current\) \{\s*return;\s*\}/);
  // O fim não olha a geração: a espera desliga em todo caminho que não foi cancelado.
  assert.match(main.slice(finallyAt), /^\.finally\(\(\) => \{\s*stopSlow\(\);\s*if \(!cancelled\) \{\s*setQuoting\(false\);\s*setQuoteSlow\(false\);\s*\}/);
  assert.doesNotMatch(main.slice(finallyAt), /quotesGen/);
});
