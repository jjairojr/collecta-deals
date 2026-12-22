import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { addBusinessDays, businessDaysLabel, deliveryBy, deliveryLabel, mayMissChristmas } = await import(
  "../lib/christmas.ts"
);

// Lote 272: a conta da data longe do Natal (até 24/12 a regra é outra, tests/lote-272.test.mjs).
// Segunda 11/01: a loja posta na quarta 13/01 (2 dias úteis de despacho).
const HOJE = "2027-01-11";

// Prazos medidos pelo Designer em 14/12 (Mini, PAC, Jadlog, SEDEX).
const PRAZOS = {
  "São Paulo": { Mini: 10, PAC: 7, Jadlog: 5, SEDEX: 3 },
  Recife: { Mini: 13, PAC: 10, Jadlog: 9, SEDEX: 6 },
  "Porto Alegre": { Mini: 11, PAC: 8, Jadlog: 6, SEDEX: 4 },
};

const ESPERADO = {
  "São Paulo": { Mini: "qua, 27/01", PAC: "sex, 22/01", Jadlog: "qua, 20/01", SEDEX: "seg, 18/01" },
  Recife: { Mini: "seg, 01/02", PAC: "qua, 27/01", Jadlog: "ter, 26/01", SEDEX: "qui, 21/01" },
  "Porto Alegre": { Mini: "qui, 28/01", PAC: "seg, 25/01", Jadlog: "qui, 21/01", SEDEX: "ter, 19/01" },
};

test("G614: previsão por cidade e serviço, pulando fim de semana", () => {
  for (const [cidade, prazos] of Object.entries(PRAZOS)) {
    for (const [servico, dias] of Object.entries(prazos)) {
      const by = deliveryBy(dias, [], HOJE);
      assert.equal(deliveryLabel(by), ESPERADO[cidade][servico], `${cidade} ${servico} (${dias} dias)`);
    }
  }
});

test("G614: a data conta 2 dias úteis para postar, depois o prazo; sem aviso longe do Natal", () => {
  for (const prazos of Object.values(PRAZOS)) {
    for (const dias of Object.values(prazos)) {
      assert.equal(mayMissChristmas(dias, [], HOJE), false, `${dias} dias`);
    }
  }
  assert.equal(deliveryBy(3, [], HOJE), addBusinessDays(addBusinessDays(HOJE, 2), 3));
  // Depois do Natal a conta pula 25/12 e 01/01: pagando em 28/12, posta 30/12 e chega 05/01.
  assert.equal(deliveryBy(3, [], "2026-12-28"), "2027-01-05");
  assert.equal(deliveryBy(1, [], "2026-12-25"), "2026-12-30");
});

test("G614: prazo 0 ou sem prazo não dá data", () => {
  assert.equal(deliveryBy(0, [], HOJE), undefined);
  assert.equal(deliveryBy(undefined, [], HOJE), undefined);
  assert.equal(deliveryBy(-1, [], HOJE), undefined);
});

test("G614: pré-venda conta da saída mais tarde; vencida não dá data", () => {
  // Saída 18/01 depois da postagem normal (13/01): 3 dias úteis a partir de 18/01.
  assert.equal(deliveryBy(3, [{ shipsFrom: "2027-01-18" }], HOJE), "2027-01-21");
  // Saída antes da postagem normal: vale a postagem normal.
  assert.equal(deliveryBy(3, [{ shipsFrom: "2027-01-12" }], HOJE), "2027-01-18");
  // Duas pré-vendas: vale a mais tarde.
  assert.equal(deliveryBy(1, [{ shipsFrom: "2027-01-18" }, { shipsFrom: "2027-01-25" }, {}], HOJE), "2027-01-26");
  // Data vencida: nenhuma data, e o texto de antes fica.
  assert.equal(deliveryBy(3, [{ shipsFrom: "2027-01-08" }], HOJE), undefined);
});

test("G614: rótulos da data e do prazo", () => {
  assert.equal(deliveryLabel("2026-12-22"), "ter, 22/12");
  assert.equal(deliveryLabel("2027-01-05"), "ter, 05/01");
  assert.equal(deliveryLabel("2026-12-27"), "dom, 27/12");
  assert.equal(businessDaysLabel(5), "até 5 dias úteis");
  assert.equal(businessDaysLabel(1), "até 1 dia útil");
});

const checkout = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8");

test("G614: cartão do frete mostra só a data; sem prazo, nenhuma linha de prazo", () => {
  const start = checkout.indexOf("carriers?.map((s) =>");
  assert.ok(start > 0);
  const card = checkout.slice(start, checkout.indexOf("price={", start));
  assert.match(card, /deliveryBy\(s\.deliveryDays, lines\)/);
  assert.match(card, /\[`Previsão: \$\{deliveryLabel\(by\)\}`\]/);
  assert.doesNotMatch(card, /Previsão: \$\{deliveryLabel\(by\)\} ·/);
  assert.match(card, /s\.deliveryDays > 0\s*\?\s*\[`\$\{businessDaysLabel\(s\.deliveryDays\)\} após a postagem`\]\s*:\s*\[\]/);
  assert.match(card, /frete grátis nesta compra/);
});

test("G614: Revisão mostra data e prazo; retirada sem previsão", () => {
  assert.match(checkout, /const reviewBy = deliveryBy\(deliveryDays, lines\);/);
  assert.match(
    checkout,
    /\{`Previsão: \$\{deliveryLabel\(reviewBy\)\} · `\}\s*<span className="whitespace-nowrap">\{businessDaysLabel\(deliveryDays\)\}<\/span>/,
  );
  const pickupText = checkout.indexOf("Dia combinado pelo WhatsApp.");
  assert.ok(pickupText > 0);
  const pickup = checkout.slice(pickupText - 400, pickupText);
  assert.doesNotMatch(pickup, /Previsão/);
});
