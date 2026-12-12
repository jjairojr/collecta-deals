import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G414: o Pix cancelado sem substituto mandava fazer outro pedido mesmo a quem já tinha feito.
const plano = readFileSync(new URL("../components/checkout/OrderStatusView.tsx", import.meta.url), "utf8").replace(/\s+/g, " ");

test("cancelado sem substituto: pagar só o Pix do pedido novo, nunca o código deste", () => {
  const tela = plano.slice(plano.indexOf('if (pix.kind === "over")'), plano.indexOf("switch (order.status)"));
  assert.match(tela, /"Este pedido foi cancelado\. Se você fez outro pedido depois, pague só o Pix dele\. Não pague com o código deste\."/);
  assert.doesNotMatch(tela, /trocado por outro mais novo/);
  // O vencido, o botão e o JA PAGUEI ficam como estão.
  assert.match(tela, /O prazo de 2 horas acabou e os itens voltaram para a loja\. Não pague com o código antigo: faça um pedido novo\./);
  assert.match(tela, /label: "FAZER PEDIDO NOVO"/);
  assert.match(tela, /<AlreadyPaid /);
});
