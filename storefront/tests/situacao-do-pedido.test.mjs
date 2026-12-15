import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { orderSituation, correiosTrackingURL, openCorreiosTracking, plainCode } = await import("../lib/order-situation.ts");

const ENVIO = { serviceID: 1, company: "Correios", serviceName: "PAC" };
const RETIRADA = { serviceID: -1, company: "Goiânia", serviceName: "Retirada" };
const JUNTAR = { serviceID: -2, company: "pedido #12", serviceName: "Junto" };
const CODIGO = "AA123456789BR";
const PRONTO = { name: "Carta", kind: "single", qty: 1, unitBRL: 10 };
const PREVENDA = { lines: [PRONTO, { ...PRONTO, name: "Caixa", kind: "sealed", shipsFrom: "2099-12-01" }] };

/** A frase como o desenho escreve: **negrito** e [link]. */
function situacao(status, shipping, extra = {}) {
  const s = orderSituation({ status, shipping, firstName: "João", number: 12, lines: [PRONTO], ...extra });
  const text = s.text.map((p) => (typeof p === "string" ? p : "strong" in p ? `**${p.strong}**` : `[${p.whatsapp}]`)).join("");
  return { ...s, text, trackingCode: s.trackingCode };
}

const MARIA = { recipientFirstName: "Maria" };
const COM_CODIGO = { trackingCode: CODIGO };
const PAGO = ["PAGO", "Pagamento confirmado, João!"];
const ENVIADO = ["ENVIADO", "Pedido enviado, João!"];
const ENTREGUE = ["ENTREGUE", "Pedido entregue, João!"];
const SEM_CODIGO = "O código de rastreio ainda não foi registrado. Quando for, ele aparece nesta página.";
const ACOMPANHE = "Acompanhe a entrega pelo código de rastreio abaixo.";
const BUSCAR = "Recebemos seu pagamento. Quando for buscar na **loja**, avise pelo botão abaixo e diga o número do pedido, #12, no balcão.";
const COMBINAR = "Recebemos seu pagamento. Vamos combinar a **retirada na loja** pelo [WhatsApp].";
const FALE = "fale com a gente pelo [WhatsApp].";

// [caso, status, entrega, extra, linha de cima e título, frase, saiu da loja, código na tela]
const CASOS = [
  ["pago, envio", "paid", ENVIO, {}, PAGO, "Recebemos seu pagamento. Vamos preparar o envio por **Correios PAC** e te avisamos pelo WhatsApp com o código de rastreio.", false, undefined],
  ["pago, envio para outra pessoa", "paid", ENVIO, MARIA, PAGO, "Recebemos seu pagamento. Vamos preparar o envio para **Maria** por **Correios PAC** e te avisamos pelo WhatsApp com o código de rastreio.", false, undefined],
  ["pago, retirada", "paid", RETIRADA, {}, PAGO, BUSCAR, false, undefined],
  ["enviado, retirada: igual a pago", "shipped", RETIRADA, COM_CODIGO, PAGO, BUSCAR, false, undefined],
  ["pago, retirada com pré-venda: sem botão, o WhatsApp fica na frase", "paid", RETIRADA, PREVENDA, PAGO, COMBINAR, false, undefined],
  ["pago, juntar", "paid", JUNTAR, MARIA, PAGO, "Recebemos seu pagamento. Estes itens vão na mesma encomenda do **pedido #12**.", false, undefined],
  ["enviado, com código", "shipped", ENVIO, COM_CODIGO, ENVIADO, `Enviamos por **Correios PAC**. ${ACOMPANHE}`, true, CODIGO],
  ["enviado para outra pessoa, com código", "shipped", ENVIO, { ...MARIA, ...COM_CODIGO }, ENVIADO, `Enviamos para **Maria** por **Correios PAC**. ${ACOMPANHE}`, true, CODIGO],
  ["enviado, sem código", "shipped", ENVIO, { trackingCode: " " }, ENVIADO, `Enviamos por **Correios PAC**. ${SEM_CODIGO}`, true, undefined],
  ["enviado para outra pessoa, sem código", "shipped", ENVIO, MARIA, ENVIADO, `Enviamos para **Maria** por **Correios PAC**. ${SEM_CODIGO}`, true, undefined],
  ["enviado, juntar, sem código", "shipped", JUNTAR, MARIA, ENVIADO, "Enviamos estes itens na mesma encomenda do **pedido #12**. O código de rastreio é o mesmo dele.", true, undefined],
  ["enviado, juntar, com código", "shipped", JUNTAR, COM_CODIGO, ENVIADO, `Enviamos estes itens na mesma encomenda do **pedido #12**. ${ACOMPANHE}`, true, CODIGO],
  ["entregue, envio", "delivered", ENVIO, COM_CODIGO, ENTREGUE, `A entrega por **Correios PAC** foi concluída. Se algo não chegou certo, ${FALE}`, true, CODIGO],
  ["entregue para outra pessoa", "delivered", ENVIO, MARIA, ENTREGUE, `A entrega para **Maria** por **Correios PAC** foi concluída. Se algo não chegou certo, ${FALE}`, true, undefined],
  ["entregue, juntar", "delivered", JUNTAR, MARIA, ENTREGUE, `A encomenda do **pedido #12**, com estes itens, foi entregue. Se algo não chegou certo, ${FALE}`, true, undefined],
  ["retirado", "delivered", RETIRADA, COM_CODIGO, ["RETIRADO", "Pedido retirado, João!"], `Este pedido já foi **retirado na loja**. Se algo não veio certo, ${FALE}`, true, undefined],
];

for (const [caso, status, shipping, extra, [eyebrow, title], text, sent, trackingCode] of CASOS) {
  test(`página do pedido: ${caso}`, () => {
    assert.deepEqual(situacao(status, shipping, extra), { eyebrow, title, text, sent, trackingCode });
  });
}

test("link de rastreio só para código dos Correios, pelo código e não pela transportadora", () => {
  const url = `https://rastreamento.correios.com.br/app/index.php?objetos=${CODIGO}`;
  assert.equal(correiosTrackingURL(CODIGO), url);
  assert.equal(correiosTrackingURL(" aa 123 456 789 br "), url);
  for (const outro of ["10000000000001", "AA12345678BR", "AA1234567890BR", "entregue em mãos", `${CODIGO}&x=1`, ""]) {
    assert.equal(correiosTrackingURL(outro), undefined);
  }
  assert.equal(plainCode("AA 123 456 789 BR"), CODIGO);
});

test("rastrear abre os Correios em aba nova, sem registrar o código em lugar nenhum", () => {
  const abertas = [];
  const registros = [];
  globalThis.window = {
    open: (...args) => void abertas.push(args),
    dataLayer: registros,
    gtag: (...args) => registros.push(args),
    fbq: (...args) => registros.push(args),
  };
  openCorreiosTracking(" aa 123 456 789 br ");
  openCorreiosTracking("10000000000001");
  delete globalThis.window;
  assert.deepEqual(abertas, [[`https://rastreamento.correios.com.br/app/index.php?objetos=${CODIGO}`, "_blank", "noopener,noreferrer"]]);
  assert.deepEqual(registros, []);
});

test("o endereço do rastreio nunca vira link na página: o GA4 guarda o endereço de todo link externo tocado", () => {
  const pagina = readFileSync(new URL("../components/checkout/OrderStatusView.tsx", import.meta.url), "utf8");
  assert.match(pagina, /onClick=\{\(\) => openCorreiosTracking\(code\)\}/);
  assert.doesNotMatch(pagina, /href=\{[^}]*(tracking|correios|code)/i);
});
