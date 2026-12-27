import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G874 (d), CEO 21/12: na Entrega, a barra de baixo só aparece depois de escolhida uma
// entrega; a retirada em Goiânia conta. A nota do #343 continua na barra. Nada muda em
// preço, frete, prazo ou na cotação.

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const view = read("components/checkout/CheckoutView.tsx");
const barAt = view.indexOf("ref={payBar}");
const bar = view.slice(barAt, view.indexOf("</form>", barAt));

test("a barra depende da escolha só na Entrega", () => {
  assert.match(view, /const showBar = step !== STEP_DELIVERY \|\| chosen !== null;/);
  assert.match(view.slice(barAt - 400, barAt), /\{showBar && \(\s*<div\s*$/);
  assert.equal(view.split("ref={payBar}").length - 1, 1);
});

test("escolha conta igual para correio, retirada, juntar pedido e cofre", () => {
  // chosen é a opção marcada do modo: a retirada vale assim que é tocada.
  assert.match(
    view,
    /const chosen: ShippingOption \| null =\s*mode === "pickup"\s*\? pickupOption\s*: mode === "join"\s*\? joinOption\s*: mode === "vault"\s*\? vaultOption\s*: \(carriers\?\.find\(\(s\) => s\.serviceID === carrierID\) \?\? null\);/,
  );
  // Nenhuma entrega vem marcada sozinha: a cotação nova limpa a escolha que não existe mais.
  assert.match(view, /setCarrierID\(\(prev\) => \(found\.some\(\(s\) => s\.serviceID === prev\) \? prev : null\)\);/);
  assert.match(view, /const \[carrierID, setCarrierID\] = useState<number \| null>\(null\);/);
});

test("a nota da barra (#343, G789) continua igual e dentro da barra", () => {
  assert.match(
    view,
    /const barNote =\s*\(topInView \? null : checkoutBarUnlockedNote\(payment, !!chosen, freeShippingMinBRL, pixCents\)\) \?\?\s*checkoutBarNote\(payment, installments, INTEREST_FREE, mode === "ship" && !!chosen && shippingCents === 0\);/,
  );
  assert.match(bar, /\{shippingWaits \? SHIPPING_PENDING_TEXT\[payment\] : barNote\}/);
  // G1262: com o teclado aberto, sai só o aviso que repete o erro do campo.
  assert.match(bar, /\{notice && !\(kbOpen && notice === fieldNotice\) && \(/);
});

test("sem a barra, o aviso da Entrega aparece no próprio passo, no celular", () => {
  const delivery = view.slice(view.indexOf('<StepCard step={STEP_DELIVERY} title={deliveryTitle}'));
  assert.match(delivery.slice(0, 600), /\{!showBar && notice && \(\s*<p role="alert"[^>]*lg:hidden[^>]*>\s*\{notice\}/);
});

test("a barra que some não leva junto o teclado nem a medida do topo (barra nula)", () => {
  assert.match(view, /if \(payBar\.current\) \{\s*payBar\.current\.style\.transform/);
  assert.match(view, /const bar = payBar\.current\?\.getBoundingClientRect\(\);/);
  // watchTopPhrase já recebe a barra nula (risco 1 do CEO no lote 256).
  assert.match(view, /watchedTop\.current = \{ phrase, bar, stop: watchTopPhrase\(phrase, bar, show\) \};/);
});

test("preço, frete e prazo não dependem da barra", () => {
  for (const name of ["shippingCents", "totalCents", "deliveryDays"]) {
    const def = view.match(new RegExp(`const ${name}[^\\n]*`));
    assert.ok(def, name);
    assert.doesNotMatch(def[0], /showBar/, name);
  }
  assert.equal(view.split("showBar").length - 1, 4);
});
