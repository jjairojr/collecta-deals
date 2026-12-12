import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 125. Depois de recusas a reserva foi solta, e a página do Mercado Pago cobraria sem conferir
// o estoque. G383: as cinco tentativas (429) levam ao carrinho, com ou sem recusa antes (Designer).
// Pedido do CEO: o formulário que não abre depois de uma recusa também leva ao carrinho; antes de
// qualquer recusa, a saída pela página continua.
const painel = readFileSync(new URL("../components/checkout/CardPaymentPanel.tsx", import.meta.url), "utf8");
const { TO_CART, brokenFormText, cardOutcome } = await import("../lib/card-in-site.ts");

const bloco = painel.match(/\{!challenge && closed && \(([\s\S]*?)\n\s{8}\)\}/)?.[1] ?? "";

test("125: o texto do carrinho é o do G382", () => {
  assert.equal(TO_CART, "Volte ao carrinho para pagar no Pix ou fazer um novo pedido.");
});

test("125: 429 diz que nada foi cobrado e leva ao carrinho, não à página", () => {
  const out = cardOutcome(429, {});
  assert.equal(out.kind, "fallback");
  assert.equal(out.toCart, true);
  assert.equal(
    out.message,
    "Muitas tentativas neste pedido. Nada foi cobrado agora. Volte ao carrinho para pagar no Pix ou fazer um novo pedido.",
  );
  assert.doesNotMatch(out.message, /Mercado Pago/);
  // O servidor manda o 429 sem mayHaveCharged: o texto não depende dele.
  assert.deepEqual(cardOutcome(429, { error: "tentativas_esgotadas" }), out);
});

const foraDoAr = (depois) =>
  [400, 401, 404].map((c) => cardOutcome(c, {}, depois)).concat([cardOutcome(502, { mayHaveCharged: false }, depois)]);

test("125: cartão fora do ar antes de uma recusa continua com a página do Mercado Pago", () => {
  for (const out of foraDoAr(false)) {
    assert.equal(out.kind, "fallback");
    assert.equal(out.toCart, false);
    assert.equal(out.message, "O pagamento com cartão aqui está fora do ar. Nada foi cobrado. Pague na página do Mercado Pago.");
  }
  // Sem dizer nada, vale o antes da recusa.
  assert.deepEqual(cardOutcome(404, {}), cardOutcome(404, {}, false));
});

test("125 (G386): cartão fora do ar depois de uma recusa leva ao carrinho", () => {
  for (const out of foraDoAr(true)) {
    assert.equal(out.kind, "fallback");
    assert.equal(out.toCart, true);
    assert.equal(
      out.message,
      "O pagamento com cartão aqui está fora do ar. Nada foi cobrado. Volte ao carrinho para pagar no Pix ou fazer um novo pedido.",
    );
  }
  // Sem a certeza de que não cobrou, continua o "confira o pedido", com ou sem recusa.
  assert.equal(cardOutcome(502, {}, true).kind, "check");
  // O 429 não depende da recusa.
  assert.deepEqual(cardOutcome(429, {}, true), cardOutcome(429, {}, false));
});

test("125 (G386): o envio passa a recusa ao cardOutcome, também na página do pedido", () => {
  assert.match(painel, /const refusedNow = useRef\(afterRefusal\);/);
  assert.match(painel, /cardOutcome\(status, reply, refusedNow\.current\)/);
  assert.match(painel, /if \(outcome\.rejected\) \{\s*setRefused\(true\);\s*refusedNow\.current = true;/);
});

test("125: a tela troca a página pelo carrinho no 429 e no formulário que não abre depois da recusa", () => {
  assert.ok(bloco, "bloco do formulário fechado");
  assert.match(painel, /case "fallback":\s*setMessage\(outcome\.message\);\s*setToCart\(outcome\.toCart\);\s*setBlocked\(true\);/);
  assert.match(painel, /const cartExit = toCart \|\| \(broken && refused\);/);
  assert.match(
    bloco,
    /\{cartExit \? \(\s*!pix && \(\s*<a href="\/carrinho" className=\{BUTTON\}>\s*VOLTAR AO CARRINHO\s*<\/a>\s*\)\s*\) : \(\s*<a href=\{initPoint\} className=\{BUTTON\}>\s*PAGAR NA PÁGINA DO MERCADO PAGO\s*<\/a>\s*\)\}/,
  );
  // Um botão só de carrinho e um só da página no bloco: nenhum caminho mostra os dois.
  assert.equal((bloco.match(/VOLTAR AO CARRINHO/g) ?? []).length, 1);
  assert.equal((bloco.match(/PAGAR NA PÁGINA DO MERCADO PAGO/g) ?? []).length, 1);
});

test("125: antes de qualquer recusa, o formulário que não abre segue com a página", () => {
  // refused começa em afterRefusal: falso no checkout, até a primeira recusa.
  assert.match(painel, /const \[refused, setRefused\] = useState\(afterRefusal\);/);
  assert.match(painel, /const \[toCart, setToCart\] = useState\(false\);/);
  // Só o 429 e a recusa ligam a saída pelo carrinho.
  assert.equal((painel.match(/setToCart\(/g) ?? []).length, 1);
});

test("125: o texto do formulário que não abre ganha o carrinho só depois da recusa", () => {
  assert.match(
    bloco,
    /\{broken && \(!message \|\| refused\) && \(\s*<p className="text-\[15px\] text-white">\s*\{brokenFormText\(\{ sent: sent\.current, refused, pixHere: pix && !afterRefusal \}\)\}\s*<\/p>/,
  );
  // Antes de qualquer recusa: igual a hoje, com ou sem envio.
  assert.equal(brokenFormText({ sent: false, refused: false, pixHere: false }), "Não conseguimos abrir o formulário do cartão aqui. Nada foi cobrado.");
  assert.equal(brokenFormText({ sent: true, refused: false, pixHere: false }), "Não conseguimos abrir o formulário do cartão aqui.");
  // Página do pedido depois da recusa (afterRefusal: pixHere falso): a frase do carrinho não muda.
  assert.equal(
    brokenFormText({ sent: false, refused: true, pixHere: false }),
    "Não conseguimos abrir o formulário do cartão aqui. Nada foi cobrado. Volte ao carrinho para pagar no Pix ou fazer um novo pedido.",
  );
  assert.equal(
    brokenFormText({ sent: true, refused: true, pixHere: false }),
    "Não conseguimos abrir o formulário do cartão aqui. Volte ao carrinho para pagar no Pix ou fazer um novo pedido.",
  );
});

test("125 (Designer): no checkout, depois da recusa, o formulário que não volta aponta para o Pix, sem 'Nada foi cobrado'", () => {
  const nova = "Não conseguimos abrir o formulário do cartão de novo. Pague no Pix ou volte ao carrinho.";
  for (const sent of [false, true]) {
    assert.equal(brokenFormText({ sent, refused: true, pixHere: true }), nova);
  }
  assert.doesNotMatch(nova, /Nada foi cobrado/);
  // Sem botão novo: com o PIX na tela, o bloco não mostra VOLTAR AO CARRINHO (o link fica embaixo do PIX).
  assert.match(painel, /\{message && pix && \(\s*<div>\s*<button type="button" onClick=\{onPix\} className=\{BUTTON\}>\s*PAGAR NO PIX/);
  // O checkout não passa afterRefusal; a página do pedido passa.
  const checkout = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8");
  const pedido = readFileSync(new URL("../components/checkout/OrderStatusView.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(checkout.match(/<CardPaymentPanel[\s\S]*?\/>/)?.[0] ?? "x", /afterRefusal/);
  assert.match(pedido.match(/<CardPaymentPanel[\s\S]*?\/>/)?.[0] ?? "", /afterRefusal/);
});

test("125: o link repetido embaixo do aviso saiu", () => {
  assert.doesNotMatch(painel, /BACK_TO_CART/);
  const aviso = painel.match(/<div ref=\{notice\} role="alert"[\s\S]*?<\/div>/)?.[0] ?? "";
  assert.ok(aviso);
  assert.doesNotMatch(aviso, /carrinho/);
});
