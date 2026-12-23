import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const { readyQuote, quoteKey } = await import("../lib/checkout.ts");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const view = readFileSync(path.join(root, "components/checkout/CheckoutView.tsx"), "utf8");

const DEPS = "}, [joining, hasCEP, cepDigits, payloadLines, payment, quoteTries, cap]);";
const mainStart = view.lastIndexOf("useEffect(() => {", view.indexOf("quote(cepDigits, payloadLines, payment)"));
const main = view.slice(mainStart, view.indexOf(DEPS, mainStart));
const layoutStart = view.indexOf("useLayoutEffect(() => {", mainStart);
const layout = view.slice(layoutStart, view.indexOf(DEPS, layoutStart));
const prefetch = view.slice(view.indexOf("const flight = `${otherMethod}|${currentQuoteKey}`;"), view.indexOf("}, [step, mode, currentQuoteKey"));

test("G977: readyQuote só devolve a cotação do mesmo CEP e carrinho, e nunca no Tentar de novo", () => {
  const lines = [{ productID: 1, qty: 2 }];
  const card = [{ serviceID: 1, priceBRL: 27.5 }];
  const key = quoteKey("01310100", lines);
  assert.equal(readyQuote({ key, carriers: card }, key, false), card);
  assert.equal(readyQuote({ key, carriers: card }, key, true), null);
  assert.equal(readyQuote({ key, carriers: card }, quoteKey("01310200", lines), false), null);
  assert.equal(readyQuote({ key, carriers: card }, quoteKey("01310100", [{ productID: 1, qty: 3 }]), false), null);
  assert.equal(readyQuote(undefined, key, false), null);
});

test("G977: com a cotação do método pronta, ela entra antes de pintar, sem espera", () => {
  assert.match(
    layout,
    /const ready = readyQuote\(methodQuotesNow\.current\[payment\], key, quoteTries !== triesQuoted\.current\);\s*if \(ready\) \{\s*reusedQuote\.current = `\$\{payment\}\|\$\{key\}`;\s*setCarriers\(ready\);\s*setCarrierDone\(\+\+carrierRun\.current\);\s*setCarrierID\(\(prev\) => \(ready\.some\(\(s\) => s\.serviceID === prev\) \? prev : null\)\);\s*setQuoteError\(false\);\s*setQuoteSlow\(false\);\s*setQuoting\(false\);/,
  );
  // A lista entra antes de soltar a espera, e o return vem antes de ligar a espera.
  assert.ok(layout.indexOf("setCarriers(ready)") < layout.indexOf("setQuoting(false)"));
  assert.ok(layout.indexOf("return;") < layout.indexOf("setQuoting(true)"));
  // Como a cotação que chega: a do mesmo CEP tira o aviso de falha da volta (G966, nota 1).
  assert.match(
    layout,
    /setQuoting\(false\);\s*if \(quoteClearsFailed\(failedCEP\.current, cepDigits\)\) \{\s*failedCEP\.current = null;\s*setResumeNote\(\(n\) => \(n\?\.text === RESUME_QUOTE_FAILED \? null : n\)\);\s*setNotice\(\(n\) => \(n === RESUME_QUOTE_FAILED \? null : n\)\);\s*\}\s*return;/,
  );
  assert.match(view, /const methodQuotesNow = useRef\(methodQuotes\);\s*methodQuotesNow\.current = methodQuotes;/);
});

test("G977: a cotação por CEP não roda de novo quando foi reaproveitada", () => {
  const early = main.indexOf("if (reusedQuote.current === `${payment}|${key}`) {\n      return;\n    }");
  assert.ok(early > 0, "sai cedo");
  assert.ok(early < main.indexOf("++carrierRun.current"));
  assert.ok(early < main.indexOf("quote(cepDigits, payloadLines, payment)"));
  assert.ok(early < main.indexOf("quoteSlowGuard("));
});

test("G977: a pré-cotação em andamento é esperada; o Tentar de novo pede outra", () => {
  assert.match(main, /const retried = quoteTries !== triesQuoted\.current;\s*triesQuoted\.current = quoteTries;/);
  assert.match(main, /const flight = retried \? undefined : prefetching\.current\.get\(`\$\{payment\}\|\$\{key\}`\);/);
  assert.match(main, /\(flight \?\? quote\(cepDigits, payloadLines, payment\)\.then\(\(services\) => cheapestFirst\(carriersOf\(services\)\)\)\)\s*\.then\(\(found\) => \{/);
  // A pré-cotação guarda a promessa enquanto anda, e tira ao terminar.
  assert.match(prefetch, /const ask = quote\(cepDigits, payloadLines, otherMethod\)\.then\(\(services\) => cheapestFirst\(carriersOf\(services\)\)\);\s*prefetching\.current\.set\(flight, ask\);/);
  // G989: ao terminar, tira só a própria promessa (o aviso de frete mudou pode ter limpado o mapa).
  assert.match(prefetch, /\.finally\(\(\) => \{\s*if \(prefetching\.current\.get\(flight\) === ask\) \{\s*prefetching\.current\.delete\(flight\);\s*\}\s*\}\);/);
  assert.match(view, /const prefetching = useRef\(new Map<string, Promise<ShippingOption\[\]>>\(\)\);/);
});

test("G977: o frete segue por método", () => {
  assert.match(main, /setMethodQuotes\(\(q\) => \(\{ \.\.\.q, \[payment\]: \{ key, carriers: found \} \}\)\);/);
  assert.match(prefetch, /setMethodQuotes\(\(q\) => \(\{ \.\.\.q, \[otherMethod\]: \{ key: currentQuoteKey, carriers: found \} \}\)\);/);
  assert.equal((view.match(/quote\(cepDigits, payloadLines, /g) ?? []).length, 2);
});
