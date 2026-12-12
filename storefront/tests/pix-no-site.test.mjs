import "./hooks.mjs";
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { copyCode, paymentToAsk, pixStage, timeLeft } = await import("../lib/pix-in-site.ts");

const source = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const cheio = { paymentId: 77, code: "000201", qrBase64: "aW1n", secondsLeft: 7200 };
const vazio = { paymentId: 77 };
const navegador = Object.getOwnPropertyDescriptor(globalThis, "navigator");

const comNavegador = (writeText, execCommand) => {
  Object.defineProperty(globalThis, "navigator", { value: { clipboard: writeText && { writeText } }, configurable: true });
  globalThis.document = { execCommand };
};

afterEach(() => {
  Object.defineProperty(globalThis, "navigator", navegador);
  delete globalThis.document;
});

const campo = () => {
  const passos = [];
  return {
    passos,
    focus: () => passos.push("focus"),
    select: () => passos.push("select"),
    setSelectionRange: (a, b) => passos.push(`${a}-${b}`),
  };
};

test("pendente com código: mostra o Pix", () => {
  assert.deepEqual(pixStage({ status: "pending", pix: cheio }), { kind: "pay", code: "000201", qrBase64: "aW1n" });
});

test("vencido, cancelado ou sem código: o Pix some e a página oferece pedido novo", () => {
  assert.equal(pixStage({ status: "expired", pix: vazio }).kind, "over");
  assert.equal(pixStage({ status: "cancelled", pix: vazio }).kind, "over");
  assert.equal(pixStage({ status: "pending", pix: vazio }).kind, "over");
  assert.equal(pixStage({ status: "expired", pix: cheio }).kind, "over");
});

test("cancelado porque o pedido anterior foi pago (replacedBy): sai do ramo do Pix (G398)", () => {
  // Chave ligada: o pedido tem Pix gerado no site.
  for (const pix of [cheio, vazio]) {
    assert.equal(pixStage({ status: "cancelled", pix, replacedBy: 41 }).kind, "none");
  }
  // Chave desligada: sem Pix no site, como já era.
  assert.equal(pixStage({ status: "cancelled", replacedBy: 41 }).kind, "none");
  // Os outros casos do #170 ficam iguais: cancelado sem replacedBy e vencido.
  assert.equal(pixStage({ status: "cancelled", pix: cheio }).kind, "over");
  assert.equal(pixStage({ status: "expired", pix: cheio, replacedBy: 41 }).kind, "over");
  assert.equal(pixStage({ status: "pending", pix: cheio, replacedBy: 41 }).kind, "pay");
  // Na página, o ramo do replacedBy é o texto do 117, com VOLTAR À LOJA e sem pedido novo.
  const page = source("components/checkout/OrderStatusView.tsx");
  const branch = page.slice(page.indexOf('if (order.status === "cancelled" && order.replacedBy)'));
  const shell = branch.slice(0, branch.indexOf("</Shell>"));
  assert.match(shell, /O pedido #\{order\.replacedBy\}, feito antes, foi pago\./);
  assert.match(shell, /não pague este pedido nem o Pix dele\./);
  assert.match(shell, /label: "VOLTAR À LOJA"/);
  assert.doesNotMatch(shell, /FAZER PEDIDO NOVO|PixPanel/);
  assert.match(page, /const pix = order \? pixStage\(order\)/);
});

test("pago, recusado ou reembolsado: segue a página de hoje", () => {
  for (const status of ["paid", "shipped", "delivered", "failed", "oversold", "refunded"]) {
    assert.equal(pixStage({ status, pix: cheio }).kind, "none", status);
  }
});

test("pedido sem Pix no site (chave desligada): nada muda em nenhuma situação", () => {
  for (const status of ["pending", "expired", "cancelled", "failed", "paid"]) {
    assert.equal(pixStage({ status }).kind, "none", status);
  }
});

test("chave desligada: só a primeira consulta leva o pagamento, como hoje", () => {
  assert.equal(paymentToAsk(0, false, "123", undefined), "123");
  assert.equal(paymentToAsk(0, false, undefined, undefined), undefined);
  for (let n = 1; n <= 60; n++) {
    assert.equal(paymentToAsk(n, false, "123", undefined), undefined);
  }
});

test("Pix no site: pergunta pelo pagamento no botão e a cada 10 consultas", () => {
  assert.equal(paymentToAsk(1, true, undefined, 77), "77");
  assert.equal(paymentToAsk(1, false, undefined, 77), undefined);
  assert.equal(paymentToAsk(10, false, undefined, 77), "77");
});

test("tempo que falta", () => {
  assert.equal(timeLeft(7_200_000), "2:00:00");
  assert.equal(timeLeft(3_599_000), "59:59");
  assert.equal(timeLeft(61_000), "01:01");
  assert.equal(timeLeft(500), "00:01");
  assert.equal(timeLeft(0), "00:00");
  assert.equal(timeLeft(-5000), "00:00");
});

test("copiar: usa a área de transferência do navegador", async () => {
  let copiado = "";
  comNavegador(async (t) => void (copiado = t), () => assert.fail("não precisava do plano B"));
  assert.equal(await copyCode("000201", campo()), true);
  assert.equal(copiado, "000201");
});

test("copiar: sem permissão ou sem o recurso, marca o código e tenta do jeito antigo", async () => {
  for (const writeText of [async () => Promise.reject(new Error("NotAllowedError")), undefined]) {
    const f = campo();
    comNavegador(writeText, (cmd) => cmd === "copy");
    assert.equal(await copyCode("000201", f), true);
    assert.deepEqual(f.passos, ["focus", "select", "0-6"]);
  }
});

test("copiar: nada funciona, o código fica marcado para copiar à mão", async () => {
  const f = campo();
  comNavegador(undefined, () => false);
  assert.equal(await copyCode("000201", f), false);
  assert.deepEqual(f.passos, ["focus", "select", "0-6"]);
  comNavegador(undefined, () => {
    throw new Error("bloqueado");
  });
  assert.equal(await copyCode("000201", campo()), false);
});

test("no celular, o botão de copiar vem antes do QR, e o código pode ser selecionado", () => {
  const painel = source("components/checkout/PixPanel.tsx");
  assert.ok(painel.indexOf("COPIAR CODIGO PIX") < painel.indexOf("data:image/png"));
  assert.match(painel, /readOnly[^]*select-all/);
});

test("a tela do Pix não leva à página do Mercado Pago", () => {
  assert.doesNotMatch(source("components/checkout/PixPanel.tsx"), /initPoint|mercadopago/i);
  const pedido = source("components/checkout/OrderStatusView.tsx");
  const telas = pedido.slice(pedido.indexOf('pix.kind === "pay"'), pedido.indexOf("switch (order.status)"));
  assert.doesNotMatch(telas, /initPoint/);
});

test("a compra é medida num lugar só, no pedido pago", () => {
  const pedido = source("components/checkout/OrderStatusView.tsx");
  assert.equal(pedido.match(/trackPurchase\(/g).length, 1);
  assert.doesNotMatch(source("components/checkout/PixPanel.tsx"), /track/);
});

test("com o cartão em confirmação, a página não mostra nenhum jeito de pagar, nem o Pix", () => {
  const pedido = source("components/checkout/OrderStatusView.tsx");
  const cartao = pedido.indexOf("if (confirming) {");
  assert.ok(cartao > 0);
  assert.ok(cartao < pedido.indexOf('if (pix.kind === "pay")'));
  assert.ok(cartao < pedido.indexOf('if (pix.kind === "over")'));
});
