import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G874, itens 1, 2, 3 e 5 do Designer (CEO 21/12): na Entrega, o CEP vem primeiro.
// "Para onde vai?", o apoio, o campo grande e o CALCULAR FRETE. A faixa do frete grátis só
// depois da cotação. O botão não cota: a cotação segue saindo sozinha no 8º dígito.

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const view = read("components/checkout/CheckoutView.tsx");
const field = read("components/checkout/Field.tsx");
const delivery = view.slice(view.indexOf("<StepCard step={STEP_DELIVERY}"), view.indexOf("<StepCard step={STEP_PAYMENT}"));

test("item 1: o cartão da Entrega se chama \"Para onde vai?\", com o apoio antes do CEP", () => {
  assert.match(view, /<StepCard step=\{STEP_DELIVERY\} title=\{deliveryTitle\} headingRef=\{stepHeading\}>/);
  assert.match(view, /ship: \["Para onde vai\?", "Digite o CEP\. O preço e o prazo aparecem aqui\."\]/);
  const apoio = delivery.indexOf("{deliveryLine && <p");
  assert.ok(apoio > 0 && apoio < delivery.indexOf('name="cep"'));
  assert.doesNotMatch(view, /Digite para ver o preço e o prazo do frete\./);
  // O passo e a Revisão continuam dizendo "Entrega".
  assert.match(view, /<ReviewBlock title="Entrega" onEdit=\{\(\) => goTo\(STEP_DELIVERY\)\}>/);
});

test("item 2: campo do CEP com 56 px e fonte de 22 px; os outros campos não mudam", () => {
  const cep = delivery.slice(delivery.indexOf('name="cep"') - 200, delivery.indexOf('name="cep"') + 400);
  // G1308/G1314: com letra grande o campo cabe na tela (fitLarge); a 100% nada muda.
  assert.match(cep, /placeholder="00000-000"\s+large\s+fitLarge\s+\/>/);
  assert.match(field, /large \? "h-\[50px\] text-\[22px\]" : "py-2\.5 text-base sm:text-sm"/);
  // 50 px do campo + 3 px de borda em cima e embaixo = 56 px.
  assert.match(field, /borderWidth: 3/);
  assert.equal(view.match(/\blarge\b(?!\w)/g).length, 1, "só o CEP é grande");
});

test("itens 2 e 5: CALCULAR FRETE (52 px, largura toda) só sem CEP completo, e não cota", () => {
  const sem = delivery.slice(delivery.indexOf("hasCEP ? ("), delivery.indexOf('<div data-field="shipping">'));
  assert.match(sem, /\) : \(\s*<button\s+type="button"\s+onClick=\{askCEP\}/);
  assert.match(sem, /h-\[52px\] w-full/);
  assert.match(sem, />\s*CALCULAR FRETE\s*</);
  const ask = view.slice(view.indexOf("const askCEP = () => {"), view.indexOf("};", view.indexOf("const askCEP = () => {")));
  assert.match(ask, /setAddressErrors\(\(e\) => \(\{ \.\.\.e, cep: validateAddress\(address\)\.cep \}\)\)/);
  assert.match(ask, /fieldAt\("cep"\)\?\.focus\(\)/);
  assert.doesNotMatch(ask, /quote|setQuoteTries|retryQuote|handleCEP/);
  // A cotação dos fretes continua só no efeito do CEP completo.
  assert.equal(view.match(/quote\(cepDigits, payloadLines, payment\)/g).length, 1);
  assert.match(view, /if \(joining \|\| !hasCEP \|\| payloadLines\.length === 0\) \{/);
});

test("ordem: apoio, CEP, botão, fretes e o link da retirada", () => {
  const order = [
    "{deliveryLine && <p",
    'name="cep"',
    "CALCULAR FRETE",
    'role="radiogroup" aria-label="Como receber"',
    "É de Goiânia-GO? Retire na loja, grátis",
  ];
  const at = order.map((t) => delivery.indexOf(t));
  assert.ok(at.every((n) => n > 0), String(at));
  assert.deepEqual(at, [...at].sort((a, b) => a - b));
});

test("item 3: a faixa do frete grátis só depois da cotação ou de uma escolha, só na Entrega", () => {
  assert.match(
    view,
    /const topBar = step === STEP_DELIVERY && carriers === null && chosen === null \? null : freeBar;/,
  );
  assert.match(view, /<BarViewEvent place="checkout" bar=\{topBar\} \/>/);
  assert.match(view, /\{topBox && step !== STEP_REVIEW && \(\s*<FreeShippingNudgeBar\s+bar=\{topBox\}/);
  // A do resumo (computador e Revisão) e a regra do frete grátis não mudam.
  assert.match(view, /<FreeShippingNudgeBar bar=\{freeBar\} pix track="bg-outline" className="mt-4/);
  assert.match(view, /const freeBar =\s+mode === "ship"/);
});

test("a nota do #343 e a barra do (d) não mudam", () => {
  assert.match(view, /\(topInView \? null : checkoutBarUnlockedNote\(payment, !!chosen, freeShippingMinBRL, pixCents\)\) \?\?/);
  assert.match(view, /const showBar = step !== STEP_DELIVERY \|\| chosen !== null;/);
  assert.equal(view.match(/phraseRef=\{topPhrase\}/g).length, 1);
});
