import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1171 (Designer, 8ª volta, C1 e C2): na Revisão do celular a barra diz só "PAGAR", e o
// "Pagamento seguro pelo Mercado Pago" da barra só aparece do sm para cima. Com o cartão no site
// marcado, a Revisão e a etapa Pagamento dizem que o cartão é digitado na próxima tela, aqui no
// site. E "em até 6x sem juros" não quebra no meio. Nenhum preço, parcela ou forma de pagamento muda.

const view = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8").replace(/\s+/g, " ");
const REVIEW = "Na próxima tela você digita o cartão aqui no site e escolhe as parcelas. Pagamento seguro pelo Mercado Pago.";
const STEP = "Na próxima tela, depois da revisão, você digita o cartão e escolhe as parcelas.";

const revisao = view.slice(view.indexOf('<ReviewBlock title="Pagamento"'), view.indexOf("</ReviewBlock>", view.indexOf('<ReviewBlock title="Pagamento"')));
const etapa = view.slice(view.indexOf("O preço dos itens muda conforme"), view.indexOf("CUPONS"));

test("C2, Revisão: com o cartão no site, diz que o cartão é digitado na próxima tela, aqui no site", () => {
  assert.ok(revisao.includes(`: cardInSite ? "${REVIEW}" : "Você escolhe as parcelas na tela do Mercado Pago, que mostra o valor de cada uma."`));
  // Só no cartão: o Pix segue com os textos de antes.
  assert.ok(revisao.includes('{payment === "pix" ? pixHere ? "O QR Code e o código copia e cola aparecem na próxima tela, aqui no site." : "O QR code do Pix aparece na tela do Mercado Pago."'));
  // Fora do breakpoint: aparece também no celular.
  const p = revisao.slice(revisao.lastIndexOf("<p", revisao.indexOf(REVIEW)), revisao.indexOf(REVIEW));
  assert.match(p, /^<p className="text-muted">/);
  assert.doesNotMatch(p, /hidden|sm:/);
});

test("C2, etapa Pagamento: a mesma ideia, depois da revisão", () => {
  assert.ok(etapa.includes(`{payment === "card" ? cardOutside ? "" : cardInSite ? "${STEP}" : "Você escolhe o número de parcelas na tela do Mercado Pago, depois de revisar o pedido." : pixHere`));
  assert.doesNotMatch(view, /Você escolhe as parcelas no próximo passo\./);
});

test("C1: \"em até 6x sem juros\" fica numa linha só na Revisão", () => {
  assert.ok(
    revisao.includes(
      'Cartão de crédito · <span className="whitespace-nowrap">{`em até ${installments}x${SEM_JUROS}`}</span>',
    ),
  );
  assert.ok(revisao.includes('"Pix · aprovação na hora"'));
  assert.doesNotMatch(view, /`Cartão de crédito · em até \$\{installments\}x\$\{SEM_JUROS\}`/);
});

test("nada de preço, parcela ou forma de pagamento muda: os textos não têm número fixo", () => {
  for (const t of [REVIEW, STEP]) {
    assert.doesNotMatch(t, /\d|R\$|juros/);
  }
});

// 9ª volta do Designer, no mesmo PR (review/design.md, "9ª volta").

test("V9-1: no navegador de app, com o cartão marcado, nenhuma frase de parcelas contradiz o aviso", async () => {
  const { cardGoesOutside } = await import("../lib/inapp.ts");
  // cardOutside só existe no navegador de app e com o cartão: fora dele vale o texto da C2.
  assert.match(view, /const cardOutside = cardGoesOutside\(inApp, payment\);/);
  assert.equal(cardGoesOutside(null, "card"), false);
  assert.equal(cardGoesOutside(null, "pix"), false);
  assert.ok(etapa.includes('payment === "card" ? cardOutside ? "" : cardInSite ?'));
  // Nenhum outro texto de parcelas na etapa fica fora da guarda.
  const semGuarda = etapa.slice(0, etapa.indexOf("cardOutside ?")).replace(/\{\/\*.*?\*\/\}/g, "");
  assert.doesNotMatch(semGuarda, /parcelas|próxima tela/);
});

test("V9-2: o rótulo do frete no resumo quebra a linha em vez de cortar", () => {
  assert.ok(view.includes('function Row({ label, value, city, wrap }: { label: string; value: string; city?: string; wrap?: boolean })'));
  assert.ok(view.includes('<dt className={`${city || wrap ? "min-w-0" : "truncate"} text-[#c9c9d1]`}>'));
  const frete = view.slice(view.indexOf("label={shippingLabel(mode, chosen, joinOrder)}"), view.indexOf("value=", view.indexOf("label={shippingLabel(mode, chosen, joinOrder)}")));
  assert.match(frete, /city=\{mode === "pickup" \? "Goiânia-GO" : undefined\} wrap $/);
  // Itens e cupom seguem com truncate.
  assert.ok(view.includes('<Row label="Itens" value={brl(itemsCents)} />'));
});

test("V9-3: CEP começando com 00 não é chamado de CEP geral da cidade", async () => {
  const { isCityCEP, noCarrierNotice, CHECK_CEP } = await import("../lib/checkout-address.ts");
  assert.equal(isCityCEP("00000000"), false);
  assert.equal(isCityCEP("00000-000"), false);
  assert.equal(isCityCEP("00999-000"), false);
  assert.equal(isCityCEP("74000000"), true);
  assert.equal(isCityCEP("01000-000"), true);
  assert.equal(noCarrierNotice("00000-000"), `Não achamos frete para esse CEP. ${CHECK_CEP}`);
});
