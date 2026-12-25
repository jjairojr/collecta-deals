import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const painel = readFileSync(new URL("../components/checkout/CardPaymentPanel.tsx", import.meta.url), "utf8");

const { TO_CART, binChanged, brickBroke, brokenFormText, cardPayBody, cardOutcome, challengeDone, offersPix, unknownCard } = await import("../lib/card-in-site.ts");
const { awaitingCard, clearCardSent, markCardSent } = await import("../lib/card-sent.ts");

test("o envio leva só o token e o que o servidor usa", () => {
  const body = cardPayBody(
    {
      token: "tok",
      payment_method_id: "master",
      issuer_id: 24,
      installments: 3,
      payer: { email: "x@y.z", identification: { type: "CPF", number: "12345678909" } },
      card_number: "nunca",
    },
    "armor.1",
  );
  assert.deepEqual(body, {
    token: "tok",
    paymentMethodId: "master",
    issuerId: "24",
    installments: 3,
    identification: { type: "CPF", number: "12345678909" },
    deviceId: "armor.1",
  });
  assert.equal(cardPayBody({}, "").installments, 1);
});

test("aprovado vai ao pedido; desafio do banco abre no site", () => {
  assert.deepEqual(cardOutcome(200, { status: "approved", paymentId: 1 }), { kind: "paid" });
  assert.deepEqual(cardOutcome(200, { status: "pending", paymentId: 9, challenge: { url: "https://acs", creq: "c" } }), {
    kind: "challenge",
    url: "https://acs",
    creq: "c",
    paymentId: 9,
  });
  assert.deepEqual(cardOutcome(200, { status: "in_process", paymentId: 9 }), { kind: "waiting", paymentId: 9 });
});

test("recusa deixa tentar de novo com a causa em português", () => {
  const r = cardOutcome(200, { status: "rejected", statusDetail: "cc_rejected_high_risk" });
  assert.equal(r.kind, "retry");
  assert.match(r.message, /segurança/);
  assert.match(cardOutcome(200, { status: "rejected", statusDetail: "desconhecido" }).message, /recusado/);
  assert.equal(cardOutcome(422, { mayHaveCharged: false }).kind, "retry");
});

test("com a certeza de que nada foi cobrado, a página do Mercado Pago é a reserva", () => {
  for (const code of [429, 404, 400, 401]) {
    assert.equal(cardOutcome(code, {}).kind, "fallback", String(code));
  }
  assert.equal(cardOutcome(502, { mayHaveCharged: false }).kind, "fallback");
});

test("sem a certeza, a tela manda conferir e não oferece pagar", () => {
  // O servidor antigo não manda o sinal: sem ele, pode ter cobrado.
  for (const code of [500, 502, 504, 599, 422, 408, 302]) {
    for (const reply of [{}, { mayHaveCharged: true }]) {
      const out = cardOutcome(code, reply);
      assert.equal(out.kind, "check", String(code));
      assert.equal(out.sent, true);
      assert.match(out.title, /confirmando o seu pagamento/);
      assert.match(out.message, /não pague de novo/);
    }
  }
  // Resposta 200 cortada ou com situação que o site não conhece.
  assert.deepEqual(cardOutcome(200, {}), cardOutcome(502, {}));
  assert.equal(cardOutcome(200, { status: "authorized" }).kind, "check");
  // O banco diz que já cobrou.
  assert.equal(cardOutcome(200, { status: "rejected", statusDetail: "cc_rejected_duplicated_payment" }).kind, "check");
});

test("pedido que não aceita mais pagamento não mostra botão de pagar", () => {
  const out = cardOutcome(409, { error: "pedido_encerrado" });
  assert.equal(out.kind, "check");
  assert.equal(out.sent, false);
});

test("a página do pedido espera a resposta do cartão que saiu deste navegador", () => {
  const kept = new Map();
  globalThis.localStorage = {
    getItem: (k) => kept.get(k) ?? null,
    setItem: (k, v) => void kept.set(k, v),
    removeItem: (k) => void kept.delete(k),
  };
  assert.equal(awaitingCard("a", "pending"), false);
  markCardSent("a", false);
  assert.equal(awaitingCard("a", "pending"), true);
  assert.equal(awaitingCard("b", "pending"), false);
  for (const status of ["paid", "shipped", "delivered", "expired", "cancelled", "oversold", "refunded"]) {
    assert.equal(awaitingCard("a", status), false, status);
  }
  // Recusado: com um envio só, a recusa é dele, e pode pagar de novo.
  assert.equal(awaitingCard("a", "failed"), false);
  // Se já havia uma recusa, o "failed" pode ser o dela: segue esperando o último envio.
  markCardSent("a", true);
  assert.equal(awaitingCard("a", "failed"), true);
  clearCardSent("a");
  assert.equal(awaitingCard("a", "failed"), false);
  assert.equal(kept.size, 0);
  globalThis.localStorage = undefined;
  markCardSent("a", false);
  clearCardSent("a");
  assert.equal(awaitingCard("a", "pending"), false);
});

test("número que o Mercado Pago não reconhece não tira o formulário da tela", () => {
  const aviso = { type: "non_critical", cause: "missing_payment_information", message: "no_payment_method_for_provided_bin" };
  assert.equal(brickBroke(aviso), false);
  assert.equal(unknownCard(aviso), true);
  assert.equal(unknownCard({ type: "non_critical", message: "outro" }), false);
  assert.equal(unknownCard(undefined), false);
  assert.equal(brickBroke({ type: "critical", cause: "fields_setup_failed" }), true);
  assert.equal(brickBroke({}), true);
  assert.equal(brickBroke(undefined), true);
});

test("apagar o número tira o aviso: o campo do Mercado Pago avisa com o número vazio", () => {
  const mp = "https://secure-fields.mercadopago.com";
  const apagou = { message: "binChange", data: { field: "cardNumber", bin: null, group: "" } };
  assert.equal(binChanged(mp, apagou), true);
  assert.equal(binChanged(mp, JSON.stringify(apagou)), true);
  assert.equal(binChanged("https://exemplo.invalid", apagou), false, "só do Mercado Pago");
  assert.equal(binChanged(mp, { message: "change", data: { field: "cardNumber" } }), false);
  assert.equal(binChanged(mp, { message: "binChange", data: { field: "securityCode" } }), false);
  assert.equal(binChanged(mp, "{"), false);
  assert.equal(binChanged(mp, null), false);
});

test("a recusa diz como ir para o Pix, e a tela mostra o caminho", () => {
  for (const detail of ["cc_rejected_insufficient_amount", "cc_rejected_max_attempts", "cc_rejected_blacklist", "outro"]) {
    const { message } = cardOutcome(200, { status: "rejected", statusDetail: detail });
    assert.ok(message.endsWith("Tente outro cartão ou pague no Pix."), detail);
  }
  // Cinco tentativas levam ao carrinho pelo botão VOLTAR AO CARRINHO (lote 125).
  assert.ok(cardOutcome(429, {}).message.endsWith(TO_CART));
  assert.ok(!cardOutcome(200, { status: "rejected", statusDetail: "cc_rejected_bad_filled_date" }).message.includes(TO_CART));
});

test("na análise de risco, o texto leva ao Pix e não manda conferir o cartão", () => {
  const { message } = cardOutcome(200, { status: "rejected", statusDetail: "cc_rejected_high_risk" });
  assert.match(message, /Pague no Pix/);
  assert.match(message, /Nada foi cobrado/);
  assert.doesNotMatch(message, /[Cc]onfira|outro cartão/);
});

test("PAGAR NO PIX só depois da recusa certa", () => {
  for (const detail of ["cc_rejected_high_risk", "cc_rejected_insufficient_amount", "cc_rejected_bad_filled_date", "outro"]) {
    assert.equal(offersPix(cardOutcome(200, { status: "rejected", statusDetail: detail })), true, detail);
  }
  assert.equal(offersPix(cardOutcome(200, { status: "cancelled" })), true);
  const nunca = [
    ["sem resposta", cardOutcome(599, {})],
    ["erro do servidor", cardOutcome(502, {})],
    ["200 estranho", cardOutcome(200, {})],
    ["em análise", cardOutcome(200, { status: "in_process", paymentId: 9 })],
    ["pendente", cardOutcome(200, { status: "pending", paymentId: 9 })],
    ["desafio do banco", cardOutcome(200, { status: "pending", paymentId: 9, challenge: { url: "https://acs", creq: "c" } })],
    ["aprovado", cardOutcome(200, { status: "approved" })],
    ["pagamento duplicado", cardOutcome(200, { status: "rejected", statusDetail: "cc_rejected_duplicated_payment" })],
    ["dados recusados antes do banco", cardOutcome(422, { mayHaveCharged: false })],
    ["muitas tentativas", cardOutcome(429, {})],
    ["fora do ar", cardOutcome(404, {})],
    ["pedido fechado", cardOutcome(409, {})],
  ];
  for (const [nome, outcome] of nunca) {
    assert.equal(offersPix(outcome), false, nome);
  }
});

test("recusa seguida de envio sem resposta: o botão do Pix some", () => {
  // Cada envio apaga o botão antes de sair; só a recusa certa o põe de volta.
  const envio = painel.slice(painel.indexOf("  const pay = async"), painel.indexOf("    let status = 0;"));
  assert.match(envio, /setMessage\(null\);\s*setPix\(false\);/);
  assert.equal((painel.match(/setPix\(/g) ?? []).length, 2, "só o envio apaga e só a recusa põe");
  assert.match(painel, /case "retry":[\s\S]*?setPix\(offersPix\(outcome\)\);/);
  // A tela de conferir (sem resposta) não tem o botão.
  const confirmando = painel.slice(painel.indexOf("  if (check) {"), painel.indexOf("  const waiting ="));
  assert.doesNotMatch(confirmando, /PAGAR NO PIX|onPix/);
  // O botão só aparece com a mensagem da recusa, que some durante o envio.
  assert.match(painel, /\{message && pix && \(\s*<div>\s*<button type="button" onClick=\{onPix\}/);
  assert.doesNotMatch(painel, /sessionStorage|localStorage/);
});

test("enviando ou confirmando, a tela não tem outro jeito de pagar nem a confiança", () => {
  const confirmando = painel.slice(painel.indexOf("  if (check) {"), painel.indexOf("  const waiting ="));
  assert.ok(confirmando.includes("CONFERIR PEDIDO"));
  assert.doesNotMatch(confirmando, /initPoint|TrustBlock|mercado-pago\.svg/);
  assert.match(painel, /\{!alone && <TrustBlock origin="pagamento" \/>\}/);
  assert.match(painel, /<div className=\{sending \? "hidden" : ""\}>/);
});

test("com o cartão pago aqui, o checkout não promete a tela do Mercado Pago; no Pix e sem a chave, sim", () => {
  const checkout = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8").replace(/\s+/g, " ");
  for (const [novo, antigo, quando] of [
    ["Na próxima tela, depois da revisão, você digita o cartão e escolhe as parcelas.", "Você escolhe o número de parcelas na tela do Mercado Pago, depois de revisar o pedido.", 'payment === "card" ? cardOutside ? "" : cardInSite'],
    ["Na próxima tela você digita o cartão aqui no site e escolhe as parcelas. Pagamento seguro pelo Mercado Pago.", "Você escolhe as parcelas na tela do Mercado Pago, que mostra o valor de cada uma.", "cardInSite"],
    ["Pagamento seguro pelo Mercado Pago.", "Você vai pagar no site do Mercado Pago.", 'cardInSite && payment === "card"'],
  ]) {
    assert.ok(checkout.includes(`${quando} ? "${novo}" : "${antigo}"`), antigo);
  }
  assert.ok(checkout.includes('juros, se houver, ${cardInSite ? "no próximo passo" : "na tela do Mercado Pago"}'));
});

test("depois de uma recusa a tela não promete a reserva; o quadro é h2, abaixo do título da página", () => {
  assert.match(painel, /<p className="text-xs text-muted">\s*\{refused\s*\?\s*"Depois da recusa[^"]*"\s*:\s*"Seus itens ficam reservados por 2 horas\."\}/);
  assert.doesNotMatch(painel, /<h1/);
});

test("formulário parado só vira 'nada foi cobrado' se nenhum cartão saiu", () => {
  assert.match(painel, /setTimeout\(\(\) => \{\s*if \(!sent\.current\) \{\s*setBroken\(true\);\s*\}\s*\}, LOAD_TIMEOUT_MS\)/);
  // O texto mora em brokenFormText (lote 125): "Nada foi cobrado" só sem envio.
  assert.match(painel, /brokenFormText\(\{ sent: sent\.current,/);
  assert.match(brokenFormText({ sent: false, refused: false, pixHere: false }), / Nada foi cobrado\.$/);
  assert.doesNotMatch(brokenFormText({ sent: true, refused: false, pixHere: false }), /Nada foi cobrado/);
});

test("no pagamento, as provas da loja abrem em outra aba: sair perde o que foi digitado", () => {
  const bloco = readFileSync(new URL("../components/cart/TrustBlock.tsx", import.meta.url), "utf8");
  assert.equal(bloco.split("{...newTab}").length - 1, 2);
});

test("quem diz se o envio está em aberto é o servidor", () => {
  const kept = new Map();
  globalThis.localStorage = {
    getItem: (k) => kept.get(k) ?? null,
    setItem: (k, v) => void kept.set(k, v),
    removeItem: (k) => void kept.delete(k),
  };
  const now = Date.now;
  try {
    // Sem marca neste navegador: outro aparelho, ou a página aberta pelo link.
    for (const status of ["pending", "failed", "expired", "cancelled"]) {
      assert.equal(awaitingCard("a", status, true), true, status);
      assert.equal(awaitingCard("a", status, false), false, status);
    }
    // Recusado, e o segundo envio ainda pode não ter chegado ao servidor.
    markCardSent("a", true);
    assert.equal(awaitingCard("a", "failed", false), true);
    Date.now = () => now() + 61_000;
    assert.equal(awaitingCard("a", "failed", false), false);
    assert.equal(awaitingCard("a", "pending", false), false);
    // O servidor antigo não diz: a marca segue valendo.
    assert.equal(awaitingCard("a", "failed"), true);
    // Marca da versão anterior do site, sem a hora.
    kept.set("collecta.card-sent.a", "rejected");
    assert.equal(awaitingCard("a", "failed", false), false);
    assert.equal(awaitingCard("a", "failed"), true);
  } finally {
    Date.now = now;
    globalThis.localStorage = undefined;
  }
});

test("fim do 3DS só com status COMPLETE", () => {
  assert.equal(challengeDone({ status: "COMPLETE" }), true);
  assert.equal(challengeDone({ status: "x" }), false);
  assert.equal(challengeDone("COMPLETE"), false);
  assert.equal(challengeDone(null), false);
});

test("item vendido depois da recusa: tela própria, sem cobrar e sem botão de pagar", async () => {
  assert.deepEqual(cardOutcome(409, { error: "esgotado", mayHaveCharged: false }), { kind: "soldout" });
  // Servidor antigo, ou sem a certeza de que não cobrou: segue a regra de antes.
  assert.equal(cardOutcome(409, { error: "esgotado" }).kind, "check");
  const unread = cardOutcome(503, { error: "estoque_indisponivel", mayHaveCharged: false });
  assert.equal(unread.kind, "retry");
  assert.match(unread.message, /Nada foi cobrado/);
  assert.equal(cardOutcome(503, { error: "estoque_indisponivel" }).kind, "check");

  const { readFileSync } = await import("node:fs");
  const panel = readFileSync(new URL("../components/checkout/CardPaymentPanel.tsx", import.meta.url), "utf8");
  assert.match(panel, /Este item acabou de ser vendido\. Nada foi cobrado agora\./);
  assert.match(panel, /href="\/carrinho"/);
  // Depois de uma recusa a tela não promete mais a reserva.
  assert.match(panel, /refused\s*\?\s*"Depois da recusa, o item não fica mais reservado/);
});

test("cupom da loja que acabou depois da recusa: frase própria, sem cobrar", async () => {
  assert.deepEqual(cardOutcome(409, { error: "cupom_esgotado", mayHaveCharged: false }), { kind: "couponGone" });
  assert.equal(cardOutcome(409, { error: "cupom_esgotado" }).kind, "check");
  const { readFileSync } = await import("node:fs");
  const panel = readFileSync(new URL("../components/checkout/CardPaymentPanel.tsx", import.meta.url), "utf8");
  assert.match(panel, /O cupom acabou de ser usado em outro pedido\. Nada foi cobrado agora\./);
});

test("pedido recusado só diz que os itens seguem reservados quando o servidor diz", async () => {
  const { readFileSync } = await import("node:fs");
  const page = readFileSync(new URL("../components/checkout/OrderStatusView.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(page, /continuam reservados\s+por alguns minutos/);
  assert.match(page, /case "failed":[\s\S]{0,200}<p className="text-sm text-\[#c9c9d1\]">\{refusedText\(order\)\}<\/p>/);
});

test("frases do pedido recusado (G375): reserva com a hora de Brasília, sem reserva avisa que outra pessoa pode comprar", async () => {
  const { refusedText, storeHour } = await import("../lib/refused-text.ts");
  assert.equal(
    refusedText({ held: true, initPoint: "https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=1", expiresAt: "2026-12-11T18:40:00Z", paymentMethod: "card" }),
    "O Mercado Pago recusou o pagamento. Nada foi cobrado. Seus itens continuam reservados até 15h40: tente outro cartão, ou volte ao carrinho e escolha Pix.",
  );
  assert.equal(
    refusedText({ held: false, expiresAt: "2026-12-11T18:40:00Z", paymentMethod: "card" }),
    "O Mercado Pago recusou o pagamento. Nada foi cobrado. Os itens não estão mais reservados e outra pessoa pode comprá-los. Tente outro cartão, ou volte ao carrinho e escolha Pix.",
  );
  // Sem hora válida, a frase do #188.
  for (const expiresAt of [undefined, "", "amanhã"]) {
    assert.equal(
      refusedText({ held: true, initPoint: "https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=1", expiresAt, paymentMethod: "card" }),
      "O Mercado Pago recusou o pagamento. Nada foi cobrado. Seus itens continuam reservados até o fim do prazo do pedido: tente outro cartão, ou volte ao carrinho e escolha Pix.",
    );
  }
  // Fora do cartão, o final de hoje.
  assert.equal(
    refusedText({ held: true, initPoint: "https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=1", expiresAt: "2026-12-11T18:40:00Z", paymentMethod: "pix" }),
    "O Mercado Pago recusou o pagamento. Nada foi cobrado. Seus itens continuam reservados até 15h40: tente de novo ou volte ao carrinho para pagar de outro jeito.",
  );
  assert.equal(
    refusedText({ held: false }),
    "O Mercado Pago recusou o pagamento. Nada foi cobrado. Os itens não estão mais reservados e outra pessoa pode comprá-los. Tente de novo ou volte ao carrinho para pagar de outro jeito.",
  );
  // Hora sem zero na frente e perto da meia-noite, no fuso de Brasília (UTC-3).
  assert.equal(storeHour("2026-12-11T12:05:00Z"), "9h05");
  assert.equal(storeHour("2026-12-12T02:59:00Z"), "23h59");
  assert.equal(storeHour("2026-12-12T03:00:00Z"), "0h00");
  assert.equal(storeHour("2026-12-12T03:05:00Z"), "0h05");
  assert.equal(storeHour("2026-12-12T00:30:00-03:00"), "0h30");
});

test("item vendido depois da recusa: carrinho e WhatsApp, sem pagar, e o envio sai da lembrança", () => {
  const vendido = painel.slice(painel.indexOf("  if (soldOut || couponGone) {"), painel.indexOf("  if (check) {"));
  assert.match(vendido, /<a href="\/carrinho" className=\{BUTTON\}>\s*VOLTAR AO CARRINHO/);
  assert.match(vendido, /<WhatsAppLink/);
  assert.doesNotMatch(vendido, /initPoint|TrustBlock|PAGAR/);
  assert.match(painel, /outcome\.kind === "soldout" \|\| outcome\.kind === "couponGone" \|\| \(outcome\.kind === "check" && !outcome\.sent\)\) \{\s*clearCardSent\(orderId\);/);
});

test("PAGAR NO PIX volta à etapa 3 com o Pix marcado e o pedido sai pelo caminho de sempre", () => {
  const checkout = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8");
  const volta = checkout.slice(checkout.indexOf("  const payByPix = () => {"), checkout.indexOf("  // Antes das telas sem item"));
  assert.match(volta, /setCardPay\(null\);\s*setPayment\("pix"\);\s*setNotice\(null\);\s*setStep\(STEP_PAYMENT\);\s*scrollToStep\(\);/);
  assert.match(volta, /forgetRecentOrder\(cardPay\.id\)/);
  // Nada guardado fora da memória da tela, nem fetch próprio: o pedido novo é o do submit.
  assert.doesNotMatch(volta, /Storage|fetch\(/);
  assert.match(checkout, /onPix=\{payByPix\}/);
});

test("a página do pedido recusado tem o segundo botão para o carrinho", () => {
  const pedido = readFileSync(new URL("../components/checkout/OrderStatusView.tsx", import.meta.url), "utf8");
  const recusado = pedido.slice(pedido.indexOf('    case "failed":'), pedido.indexOf('    case "expired":'));
  assert.match(recusado, /label: "TENTAR DE NOVO"/);
  // Com TENTAR DE NOVO (no site ou na página do Mercado Pago), o carrinho vem como segundo botão (lote 121).
  assert.match(recusado, /secondary=\{retry\.kind === "cart" \? undefined : \{ href: "\/carrinho", label: "VOLTAR AO CARRINHO", button: true \}\}/);
});
