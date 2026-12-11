import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 125. Depois de recusas a reserva foi solta, e a página do Mercado Pago cobraria sem conferir
// o estoque. G383: as cinco tentativas (429) levam ao carrinho, com ou sem recusa antes (Designer).
// Pedido do CEO: o formulário que não abre depois de uma recusa também leva ao carrinho; antes de
// qualquer recusa, a saída pela página continua.
const painel = readFileSync(new URL("../components/checkout/CardPaymentPanel.tsx", import.meta.url), "utf8");
const { TO_CART, cardOutcome } = await import("../lib/card-in-site.ts");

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

test("125: cartão fora do ar continua com a página do Mercado Pago (fora do lote)", () => {
  for (const out of [cardOutcome(404, {}), cardOutcome(400, {}), cardOutcome(401, {}), cardOutcome(502, { mayHaveCharged: false })]) {
    assert.equal(out.kind, "fallback");
    assert.equal(out.toCart, false);
    assert.match(out.message, /Pague na página do Mercado Pago\.$/);
  }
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
    /\{broken && \(!message \|\| refused\) && \(\s*<p className="text-\[15px\] text-white">\s*Não conseguimos abrir o formulário do cartão aqui\.\{!sent\.current && " Nada foi cobrado\."\}\s*\{refused && ` \$\{TO_CART\}`\}\s*<\/p>/,
  );
});

test("125: o link repetido embaixo do aviso saiu", () => {
  assert.doesNotMatch(painel, /BACK_TO_CART/);
  const aviso = painel.match(/<div ref=\{notice\} role="alert"[\s\S]*?<\/div>/)?.[0] ?? "";
  assert.ok(aviso);
  assert.doesNotMatch(aviso, /carrinho/);
});
