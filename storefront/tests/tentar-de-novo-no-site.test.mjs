import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 121: depois de recusa do cartão no site, TENTAR DE NOVO volta ao cartão do site, que
// confere o estoque; a recusa na página do Mercado Pago continua indo para lá.
const { retryAction } = await import("../lib/order-retry.ts");
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const FORM = { publicKey: "APP_USR-pub", amountBRL: 250, maxInstallments: 6 };
const MP = "https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=1";

test("recusa no site: TENTAR DE NOVO abre o cartão do site, nunca a página do Mercado Pago", () => {
  assert.deepEqual(retryAction({ siteRefusal: true, cardForm: FORM, initPoint: MP }), { kind: "site", form: FORM });
  // Sem como tentar no site (tentativas esgotadas, chave desligada): carrinho, não a página.
  assert.deepEqual(retryAction({ siteRefusal: true, initPoint: MP }), { kind: "cart" });
});

test("recusa na página do Mercado Pago: TENTAR DE NOVO continua indo para lá", () => {
  assert.deepEqual(retryAction({ initPoint: MP }), { kind: "page", href: MP });
  // Um cardForm sem a recusa no site não muda o caminho.
  assert.deepEqual(retryAction({ cardForm: FORM, initPoint: MP }), { kind: "page", href: MP });
  assert.deepEqual(retryAction({}), { kind: "cart" });
});

test("a página do pedido recusado usa a escolha e abre o cartão do site no lugar", () => {
  const p = le("components/checkout/OrderStatusView.tsx");
  const recusado = p.slice(p.indexOf('    case "failed":'), p.indexOf('    case "expired":'));
  assert.match(recusado, /retry\.kind === "site"\s*\? \{ label: "TENTAR DE NOVO", onClick: \(\) => openRetry\(retry\.form\) \}/);
  assert.match(recusado, /retry\.kind === "page"\s*\? \{ href: retry\.href, label: "TENTAR DE NOVO", external: true \}/);
  assert.doesNotMatch(recusado, /order\.initPoint/);
  // O cartão do site abre antes de qualquer outra tela, com o formulário guardado no toque.
  assert.ok(p.indexOf("if (retryCard) {") > 0 && p.indexOf("if (retryCard) {") < p.indexOf("if (confirming) {"));
  assert.match(p, /<CardPaymentPanel\s+orderId=\{order\.id\}\s+number=\{order\.number\}\s+form=\{retryCard\}/);
  // Já houve recusa: o cartão não promete a reserva de 2 horas.
  assert.match(p, /initPoint=\{order\.initPoint \?\? ""\}\s+afterRefusal\s+onPix/);
  assert.match(le("components/checkout/CardPaymentPanel.tsx"), /const \[refused, setRefused\] = useState\(afterRefusal\);/);
  // PAGAR NO PIX leva ao checkout, sem o aviso deste pedido.
  assert.match(p, /onPix=\{\(\) => \{\s*forgetRecentOrder\(order\.id\);\s*router\.push\("\/checkout"\);/);
  // O botão fica na página: TENTAR DE NOVO não é link.
  // G1323: o botão principal é o de sempre (BUTTON), só o do Pix vencido é largo.
  assert.match(p, /const main = wide \? AGAIN_BUTTON : BUTTON;/);
  assert.match(p, /"onClick" in primary \? \(\s*<button type="button" onClick=\{primary\.onClick\} className=\{main\}>/);
});

test("os campos vêm do servidor só na página do pedido", () => {
  const c = le("lib/checkout.ts");
  assert.match(c, /siteRefusal\?: boolean;/);
  assert.match(c, /cardForm\?: CardForm;/);
  const go = readFileSync(new URL("../../internal/api/orders.go", import.meta.url), "utf8");
  assert.match(go, /out\.SiteRefusal = status == orders\.StatusFailed && o\.MP\.SiteCardTries > 0 && !o\.MP\.HeldAfterRefusal/);
  assert.match(go, /view\.CardForm = s\.siteCardRetry\(o, view\)/);
});

test("G382: recusa no site sem nova tentativa não promete outro cartão; com tentativa, a frase do G375 fica", async () => {
  const { refusedText } = await import("../lib/refused-text.ts");
  const base = "O Mercado Pago recusou o pagamento. Nada foi cobrado. Os itens não estão mais reservados e outra pessoa pode comprá-los. ";
  assert.equal(refusedText({ paymentMethod: "card", siteRefusal: true }), base + "Volte ao carrinho para pagar no Pix ou fazer um novo pedido.");
  assert.equal(refusedText({ paymentMethod: "card", siteRefusal: true, cardForm: FORM }), base + "Tente outro cartão, ou volte ao carrinho e escolha Pix.");
  // Recusa na página do Mercado Pago com a página: sem mudança. Sem a página (só VOLTAR AO CARRINHO): frase nova.
  assert.equal(
    refusedText({ paymentMethod: "card", held: true, initPoint: MP }),
    "O Mercado Pago recusou o pagamento. Nada foi cobrado. Seus itens continuam reservados até o fim do prazo do pedido: tente outro cartão, ou volte ao carrinho e escolha Pix.",
  );
  assert.equal(
    refusedText({ paymentMethod: "card", held: true }),
    "O Mercado Pago recusou o pagamento. Nada foi cobrado. Seus itens continuam reservados até o fim do prazo do pedido: volte ao carrinho para pagar no Pix ou fazer um novo pedido.",
  );
  assert.equal(refusedText({ paymentMethod: "pix" }), base + "Tente de novo ou volte ao carrinho para pagar de outro jeito.");
});
