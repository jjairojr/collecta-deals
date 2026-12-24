import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// #397, rodada do Designer (21/12 ~12h30): o título e a linha de apoio da Entrega seguem a forma de
// receber. Retirada e cofre não pedem CEP; juntar perde a linha pixel repetida.

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const view = read("components/checkout/CheckoutView.tsx");
const delivery = view.slice(view.indexOf("<StepCard step={STEP_DELIVERY}"), view.indexOf("<StepCard step={STEP_PAYMENT}"));

test("texto do Designer, palavra por palavra, para cada forma de receber", () => {
  const table = view.slice(view.indexOf("const DELIVERY_TEXT"), view.indexOf("};", view.indexOf("const DELIVERY_TEXT")));
  for (const [mode, title, line] of [
    ["ship", "Para onde vai?", "Digite o CEP. O preço e o prazo aparecem aqui."],
    ["pickup", "Retirar na loja", "Você busca na loja em Goiânia-GO. Não precisa de CEP."],
    ["join", "Juntar com um pedido pago", "Vai na mesma encomenda do pedido que você já pagou."],
    ["vault", "Guardar no meu cofre", "Agora não precisa de CEP. Você informa o endereço quando enviar o cofre."],
  ]) {
    assert.ok(table.includes(`${mode}: [${JSON.stringify(title)}, ${JSON.stringify(line)}]`), mode);
  }
  assert.match(delivery, /^<StepCard step=\{STEP_DELIVERY\} title=\{deliveryTitle\} headingRef=\{stepHeading\}>/);
  assert.match(view, /const \[deliveryTitle, deliveryHelp\] = DELIVERY_TEXT\[mode\];/);
});

test("envio: a linha de apoio só enquanto o CEP não tem 8 números", () => {
  assert.match(view, /const deliveryLine = mode === "ship" && hasCEP \? null : deliveryHelp;/);
  assert.equal(delivery.match(/\{deliveryLine && <p /g)?.length, 1, "uma linha só, para todos os modos");
  assert.ok(delivery.indexOf("{deliveryLine && <p") < delivery.indexOf('{mode === "join" ? ('));
});

test("retirada e cofre: sem CEP, CALCULAR e fretes; só o cartão marcado e o link de volta", () => {
  assert.match(view, /const localScreen = mode === "pickup" \|\| mode === "vault";/);
  assert.match(delivery, /\{!localScreen && \(\s*<Field[^>]*?name="cep"/);
  assert.match(delivery, /\{localScreen \? null : hasCEP \? \(/);
  assert.match(delivery, /\{hasCEP && !localScreen && !carriers\?\.length && \(/);
  assert.match(delivery, /\{hasCEP &&\s*!localScreen &&\s*carriers\?\.map\(/);
  // Um cartão só: na retirada não aparece o cofre, e no cofre não aparece a retirada.
  // G913: o cartão da retirada mora em pickupCard e entra na lista antes ou depois dos fretes.
  assert.match(view, /const pickupCard = pickupOption && pickupAsCard && mode !== "vault" && \(/);
  assert.match(delivery, /\{pickupFirst && pickupCard\}/);
  assert.match(delivery, /\{!pickupFirst && pickupCard\}/);
  assert.match(delivery, /\{vaultOption && vaultAsCard && mode !== "pickup" && \(/);
  // O link vem logo depois da lista e volta ao envio com o foco no CEP.
  const link = delivery.indexOf("{localScreen && <ModeLink onClick={leaveLocal}>Prefere receber em casa?</ModeLink>}");
  assert.ok(link > delivery.indexOf('role="radiogroup" aria-label="Como receber"'));
  assert.ok(link < delivery.indexOf("ENDERECO DE ENTREGA"));
  const leave = view.slice(view.indexOf("const leaveLocal = () => {"), view.indexOf("};", view.indexOf("const leaveLocal = () => {")));
  assert.match(leave, /flushSync\(\(\) => pickMode\("ship"\)\);\s*fieldAt\("cep"\)\?\.focus\(\{ preventScroll: true \}\);\s*stepHeading\.current\?\.scrollIntoView/);
});

test("a retirada escolhida na lista fica com a mesma tela, e a tela volta ao título", () => {
  assert.match(view, /leaveCEP\(\);\s*showLocal\("pickup"\);/);
  assert.match(delivery, /leaveCEP\(\);\s*showLocal\("vault"\);/);
  const show = view.slice(view.indexOf("const showLocal = "), view.indexOf("};", view.indexOf("const showLocal = ")));
  assert.match(show, /flushSync\(\(\) => pickMode\(m\)\);\s*stepHeading\.current\?\.scrollIntoView/);
});

test("juntar sem a linha pixel repetida; cofre sem o bloco ENDERECO", () => {
  assert.doesNotMatch(view, /JUNTAR COM OUTRO PEDIDO/);
  assert.match(delivery, /Só vale para pedido já pago e ainda não enviado/);
  assert.match(delivery, /<ModeLink onClick=\{leaveJoin\}>Escolher outra forma de receber<\/ModeLink>/);
  assert.doesNotMatch(view, />ENDERECO<\/h3>/);
  assert.doesNotMatch(view, /COFRE_SEM_ENDERECO/);
});
