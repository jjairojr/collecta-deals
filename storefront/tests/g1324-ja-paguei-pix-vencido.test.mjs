import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1324: a resposta do JA PAGUEI quando o Pix venceu. Texto aprovado pelo CEO (design.md, G1324).
const w = await import("../lib/order-waiting.ts");
const { orderMessage } = await import("../lib/whatsapp.ts");
const tela = readFileSync(new URL("../components/checkout/OrderStatusView.tsx", import.meta.url), "utf8");
const plano = tela.replace(/\s+/g, " ");

test("G1324: os textos aprovados, sem prazo, estorno nem travessão", () => {
  assert.deepEqual({ ...w.CHECK_HELP_OVER }, {
    title: "Ainda não vimos este pagamento.",
    paid: "Se o dinheiro saiu da sua conta, não pague de novo. Mande o comprovante para a gente:",
    talk: "Já paguei: falar no WhatsApp",
  });
  assert.equal(
    w.overRefusedText("COMPRAR DE NOVO"),
    "Se o banco recusou o código vencido, nada foi pago. Aí é só tocar em COMPRAR DE NOVO, lá em cima.",
  );
  assert.equal(
    w.overRefusedText("FAZER PEDIDO NOVO"),
    "Se o banco recusou o código vencido, nada foi pago. Aí é só tocar em FAZER PEDIDO NOVO, lá em cima.",
  );
  assert.equal(w.overRefusedText(null), "Se o banco recusou o código vencido, nada foi pago.");
  const todos = [...Object.values(w.CHECK_HELP_OVER), w.overRefusedText("COMPRAR DE NOVO"), w.overRefusedText(null)].join(" ");
  assert.doesNotMatch(todos, /segundos|minutos|horas|estorn|devolv|reembols|[—–]/i);
  // Os textos de antes do toque e de quando a loja não responde não mudam.
  assert.match(w.CHECK_HELP.none, /^Pagou e a página não mudou\?/);
  assert.match(w.CHECK_HELP.failed, /^Não deu para conferir agora\./);
});

test("G1324: o WhatsApp da resposta leva a frase pronta de quem pagou", () => {
  assert.match(orderMessage(9999, "paguei"), /Paguei o pedido #9999 e a página não atualizou/);
  assert.match(plano, /<TalkButton number=\{number\} kind="paguei" origin="pedido_paguei" className="mt-1 inline-flex min-h-11 [^"]*" > \{CHECK_HELP_OVER\.talk\} <\/TalkButton>/);
});

test("G1324: o texto novo só sai depois do toque, no Pix vencido; o resto fica igual", () => {
  assert.match(plano, /const overText = over && answer === "waiting" \? over : null;/);
  // Comprar de novo ou esgotado: só com o pedido vencido. No esgotado não há o que comprar.
  assert.match(plano, /over=\{order\.status === "expired" \? \{ action: view\.soldOut \? null : "COMPRAR DE NOVO" \} : undefined\}/);
  // Pedido sem SKU: FAZER PEDIDO NOVO; o cancelado não muda.
  assert.match(plano, /over=\{order\.status === "cancelled" \? undefined : \{ action: "FAZER PEDIDO NOVO" \}\}/);
  assert.equal((plano.match(/ over=\{/g) ?? []).length, 2);
  // Trocado por outro pedido (#N novo): sem over.
  const trocado = plano.slice(plano.indexOf('if (pix.kind === "over" && newer)'), plano.indexOf('if (pix.kind === "over") {'));
  assert.match(trocado, /<AlreadyPaid number=\{order\.number\} checking=\{checking\} answer=\{answer\} down=\{storeDown\} onClick=\{tapCheck\} \/>/);
  assert.doesNotMatch(trocado, /over=/);
});

test("G1324: o \"lá em cima\" vale, porque a ação de compra vem antes do JA PAGUEI na página", () => {
  const again = plano.slice(plano.indexOf("if (again) {"), plano.indexOf('if (pix.kind === "over" && newer)'));
  assert.ok(again.indexOf("COMPRAR DE NOVO </a>") < again.indexOf("<AlreadyPaid"));
  assert.ok(again.indexOf("FALAR NO WHATSAPP </button>") < again.indexOf("<AlreadyPaid"));
  const over = plano.slice(plano.indexOf('if (pix.kind === "over") {'), plano.indexOf("switch (order.status)"));
  assert.ok(over.indexOf('label: "FAZER PEDIDO NOVO"') < over.indexOf("<AlreadyPaid"));
  // A ação fica no fluxo da página, sem barra presa embaixo.
  assert.doesNotMatch(again + over, /fixed|sticky/);
});
