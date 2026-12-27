import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G409: com a página aberta, a consulta que falhava só agendava a próxima, sem nada na
// tela; o JA PAGUEI voltava igual, sem dizer se conferiu.
const w = await import("../lib/order-waiting.ts");
const tela = readFileSync(new URL("../components/checkout/OrderStatusView.tsx", import.meta.url), "utf8");
const plano = tela.replace(/\s+/g, " ");

test("textos do Designer (lote 133, a1 a a3), sem travessão", () => {
  assert.equal(w.STORE_DOWN, "Não conseguimos falar com a loja agora. Se você já pagou, não pague de novo. A página segue tentando sozinha.");
  assert.equal(w.CHECK_HELP.failed, "Não deu para conferir agora. Tente de novo em alguns segundos. Se você já pagou, não pague de novo: ");
  assert.equal(w.CHECK_HELP.waiting, "Ainda não recebemos este pagamento. Pode levar alguns segundos. Se você já pagou, não pague de novo: ");
  assert.equal(w.CHECK_HELP.none, "Pagou e a página não mudou? Pode levar alguns segundos. Não pague de novo: ");
  for (const t of [w.STORE_DOWN, ...Object.values(w.CHECK_HELP)]) {
    assert.doesNotMatch(t, /[—–]/);
  }
});

test("o aviso sai depois de 2 consultas seguidas sem resposta, e o CONFERINDO dura 1 s", () => {
  assert.equal(w.DOWN_AFTER, 2);
  assert.equal(w.CHECKING_MIN_MS, 1000);
});

test("o toque respondido: ainda sem pagamento nos estados sem pagar; nada se a tela já mudou", () => {
  for (const s of ["pending", "expired", "cancelled", "failed"]) {
    assert.equal(w.answerFor(s), "waiting", s);
  }
  for (const s of ["paid", "shipped", "delivered", "refunded", "oversold"]) {
    assert.equal(w.answerFor(s), null, s);
  }
});

test("falha com a página aberta conta seguida; resposta zera", () => {
  assert.match(plano, /\} else if \(opened\.current\) \{ setMisses\(\(n\) => n \+ 1\); setDown\(\(n\) => n \+ 1\); finishCheck\("failed"\);/);
  assert.match(plano, /setPhase\("ready"\); setDown\(0\); finishCheck\(answerFor\(o\.status\)\);/);
  assert.match(plano, /const storeDown = down >= DOWN_AFTER;/);
});

test("só o toque em JA PAGUEI pede retorno; voltar à aba e o fim do Pix não", () => {
  assert.match(plano, /const checkNow = useCallback\(\(tap = false\) => \{/);
  assert.match(plano, /const tapCheck = \(\) => checkNow\(true\);/);
  assert.match(plano, /onTimeUp=\{checkNow\}/);
  assert.doesNotMatch(plano, /<AlreadyPaid [^>]*onClick=\{checkNow\}/);
});

test("o aviso aparece em toda tela que espera pagamento", () => {
  assert.equal((tela.match(/down=\{storeDown\}/g) || []).length, 5, "Pix, Pix que não vale mais, Pix do pedido trocado (lote 172), Pix para comprar de novo (lote 242) e pendente com JA PAGUEI");
  const confirmando = plano.slice(plano.indexOf("if (confirming) {"), plano.indexOf('if (pix.kind === "pay")'));
  assert.match(confirmando, /\{storeDown && <StoreDown \/>\}/);
  const pendente = plano.slice(plano.indexOf('case "pending": {'), plano.indexOf('case "failed":'));
  assert.match(pendente, /\{storeDown && !late && <StoreDown \/>\}/);
});

test("a linha do JA PAGUEI troca pelo retorno e é lida pelo leitor de tela", () => {
  // G1324: a área viva é a mesma no texto de sempre e no do Pix vencido.
  assert.match(plano, /<div aria-live="polite" className=\{`mt-3 text-\[13px\] text-muted\$\{overText \? " leading-\[1\.5\]" : ""\}`\}>/);
  assert.match(plano, /\) : \( <p> \{CHECK_HELP\[answer \?\? "none"\]\}/);
  assert.equal((plano.match(/aria-live="polite"/g) ?? []).length, 1);
});
