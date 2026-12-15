import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 172, parte do site: o pedido #A, trocado pelo #N do mesmo comprador (supersededBy,
// do servidor no #248), diz "Você fez o pedido #N depois. Pague só o #N.". Textos do Designer
// (design.md "Lote 172"). Sem link para o #N nem para o carrinho; nunca "expirado" nem "foi pago".
const { supersededNumber, supersededLine } = await import("../lib/checkout.ts");
const { pixStage } = await import("../lib/pix-in-site.ts");
const le = (p) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\s+/g, " ");
const tela = le("../components/checkout/OrderStatusView.tsx");
const conta = le("../app/conta/pedidos/page.tsx");

const pixRamo = tela.slice(tela.indexOf('if (pix.kind === "over" && newer)'), tela.indexOf('if (pix.kind === "over") {'));
const fim = tela.slice(tela.indexOf('case "cancelled":'), tela.indexOf('case "refunded":'));
const cartaoBloco = fim.slice(fim.indexOf("if (newer) {"));
const cartaoRamo = cartaoBloco.slice(0, cartaoBloco.indexOf("</Shell>"));
const canceladoRamo = fim.slice(fim.indexOf('if (order.status === "cancelled") {'), fim.indexOf('title="Pedido expirado"'));

test("172.1: o número do pedido novo só vale para cancelado, sem replacedBy e com número de verdade", () => {
  assert.equal(supersededNumber({ status: "cancelled", supersededBy: 128 }), 128);
  // Sem o campo (pedido antigo ou servidor de antes do #248), 0 ou lixo: não trocado.
  assert.equal(supersededNumber({ status: "cancelled" }), undefined);
  assert.equal(supersededNumber({ status: "cancelled", supersededBy: 0 }), undefined);
  assert.equal(supersededNumber({ status: "cancelled", supersededBy: -3 }), undefined);
  assert.equal(supersededNumber({ status: "cancelled", supersededBy: 1.5 }), undefined);
  assert.equal(supersededNumber({ status: "cancelled", supersededBy: "128" }), undefined);
  // Outro status: nada muda, mesmo com o campo.
  for (const status of ["pending", "expired", "paid", "failed", "shipped", "delivered", "refunded", "oversold"]) {
    assert.equal(supersededNumber({ status, supersededBy: 128 }), undefined, status);
  }
  // O anterior pago (replacedBy, lote 117) tem a vez, com o texto de hoje.
  assert.equal(supersededNumber({ status: "cancelled", replacedBy: 41, supersededBy: 128 }), undefined);
  assert.equal(supersededLine(128), "Você fez o pedido #128 depois. Pague só o #128.");
  // O Pix do trocado segue no ramo "over" (é lá que entra o texto novo).
  assert.equal(pixStage({ status: "cancelled", pix: { code: "x" }, supersededBy: 128 }).kind, "over");
});

test("172.2: Pix do pedido trocado: selo TROCADO PELO #N, texto do Designer, só o JA PAGUEI", () => {
  assert.ok(pixRamo.length > 0, "ramo do Pix trocado");
  assert.match(pixRamo, /title="Este Pix não vale mais"/);
  assert.match(pixRamo, /pixelText\(`PEDIDO \$\{number\} · TROCADO PELO #\$\{newer\}`\)/);
  assert.match(pixRamo, /\{supersededLine\(newer\)\} <strong className="text-white">Não pague o Pix deste pedido\.<\/strong>/);
  assert.match(pixRamo, /<AlreadyPaid /);
  assert.doesNotMatch(pixRamo, /<Actions|href=|FAZER PEDIDO NOVO|\/carrinho|expirad|foi pago/i);
  // O ramo do trocado vem antes do Pix cancelado de hoje, que não muda.
  assert.ok(tela.indexOf('if (pix.kind === "over" && newer)') < tela.indexOf('if (pix.kind === "over") {'));
});

test("172.3: cartão ou Mercado Pago do pedido trocado: título novo e VOLTAR À LOJA", () => {
  assert.ok(cartaoRamo.length > 0, "ramo do cartão trocado");
  assert.match(cartaoRamo, /title="Este pedido foi trocado"/);
  assert.match(cartaoRamo, /pixelText\(`PEDIDO \$\{number\} · TROCADO PELO #\$\{newer\}`\)/);
  assert.match(cartaoRamo, /\{supersededLine\(newer\)\}\{" "\} <strong className="text-white">Não pague este pedido, nem pela página do Mercado Pago\.<\/strong>/);
  assert.match(cartaoRamo, /<Actions primary=\{\{ href: "\/", label: "VOLTAR À LOJA" \}\} \/>/);
  assert.doesNotMatch(cartaoRamo, /\/carrinho|\/pedido\/|FAZER PEDIDO NOVO|TIME OUT|expirad|foi pago/i);
  // Ordem: replacedBy (lote 117), depois o trocado, depois o cancelado sem número, por fim o expirado.
  const ordem = ["order.replacedBy) {", "if (newer) {", 'if (order.status === "cancelled") {', 'title="Pedido expirado"'].map((t) => fim.indexOf(t));
  assert.deepEqual([...ordem].sort((a, b) => a - b), ordem);
  assert.ok(ordem.every((i) => i >= 0));
});

test("172.4: cancelado sem o número deixa de dizer expirado; o expirado fica igual", () => {
  assert.match(canceladoRamo, /title="Este pedido foi cancelado"/);
  assert.match(canceladoRamo, /pixelText\(`PEDIDO \$\{number\} · CANCELADO`\)/);
  assert.match(canceladoRamo, /Este pedido não vale mais\. Se você fez outro pedido depois, pague só ele\./);
  assert.match(canceladoRamo, /label: "VOLTAR AO CARRINHO"/);
  assert.doesNotMatch(canceladoRamo, /expirad|TIME OUT|2 horas/i);
  const expirado = fim.slice(fim.indexOf('title="Pedido expirado"'));
  assert.match(expirado, /PEDIDO \$\{number\} · TIME OUT/);
  assert.match(expirado, /A reserva de 2 horas acabou e os itens voltaram para a loja\. Monte o carrinho de novo para fazer um novo pedido\./);
});

test("172.5: Minha conta mostra TROCADO PELO #N e a linha, sem link para o #N", () => {
  assert.match(conta, /const newer = supersededNumber\(o\);/);
  assert.match(conta, /pixelText\(`PEDIDO #\$\{o\.number\} · \$\{newer \? `TROCADO PELO #\$\{newer\}` : STATUS_LABEL\[o\.status\]\}`\)/);
  assert.match(conta, /\{newer && <div className="mt-1 text-xs text-muted">\{supersededLine\(newer\)\}<\/div>\}/);
  assert.match(conta, /cancelled: "CANCELADO"/);
  // O único link de cada pedido segue sendo o dele mesmo.
  assert.equal((conta.match(/href=\{`\/pedido\//g) || []).length, 1);
  assert.match(conta, /href=\{`\/pedido\/\$\{o\.id\}`\}/);
});
