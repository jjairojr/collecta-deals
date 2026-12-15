import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { addBusinessDays, businessDaysLabel, deliveryBy, deliveryLabel, mayMissChristmas } = await import(
  "../lib/christmas.ts"
);

// Segunda 14/12: a loja posta na terça 15/12 (1 dia útil de despacho).
const HOJE = "2026-12-14";

// Prazos medidos pelo Designer em 14/12 (Mini, PAC, Jadlog, SEDEX).
const PRAZOS = {
  "São Paulo": { Mini: 10, PAC: 7, Jadlog: 5, SEDEX: 3 },
  Recife: { Mini: 13, PAC: 10, Jadlog: 9, SEDEX: 6 },
  "Porto Alegre": { Mini: 11, PAC: 8, Jadlog: 6, SEDEX: 4 },
};

const ESPERADO = {
  "São Paulo": { Mini: "qua, 30/12", PAC: "qui, 24/12", Jadlog: "ter, 22/12", SEDEX: "sex, 18/12" },
  Recife: { Mini: "ter, 05/01", PAC: "qua, 30/12", Jadlog: "ter, 29/12", SEDEX: "qua, 23/12" },
  "Porto Alegre": { Mini: "qui, 31/12", PAC: "seg, 28/12", Jadlog: "qua, 23/12", SEDEX: "seg, 21/12" },
};

test("G614: previsão por cidade e serviço, pulando fim de semana, 25/12 e 01/01", () => {
  for (const [cidade, prazos] of Object.entries(PRAZOS)) {
    for (const [servico, dias] of Object.entries(prazos)) {
      const by = deliveryBy(dias, [], HOJE);
      assert.equal(deliveryLabel(by), ESPERADO[cidade][servico], `${cidade} ${servico} (${dias} dias)`);
    }
  }
});

test("G614: a data é a mesma conta do aviso de Natal", () => {
  for (const prazos of Object.values(PRAZOS)) {
    for (const dias of Object.values(prazos)) {
      assert.equal(deliveryBy(dias, [], HOJE) > "2026-12-24", mayMissChristmas(dias, [], HOJE), `${dias} dias`);
    }
  }
  assert.equal(deliveryBy(3, [], HOJE), addBusinessDays(addBusinessDays(HOJE, 1), 3));
});

test("G614: prazo 0 ou sem prazo não dá data", () => {
  assert.equal(deliveryBy(0, [], HOJE), undefined);
  assert.equal(deliveryBy(undefined, [], HOJE), undefined);
  assert.equal(deliveryBy(-1, [], HOJE), undefined);
});

test("G614: pré-venda conta da saída mais tarde; vencida não dá data", () => {
  // Saída 21/12 depois da postagem normal (15/12): 3 dias úteis a partir de 21/12.
  assert.equal(deliveryBy(3, [{ shipsFrom: "2026-12-21" }], HOJE), "2026-12-24");
  // Saída antes da postagem normal: vale a postagem normal.
  assert.equal(deliveryBy(3, [{ shipsFrom: "2026-12-14" }], HOJE), "2026-12-18");
  // Duas pré-vendas: vale a mais tarde.
  assert.equal(deliveryBy(1, [{ shipsFrom: "2026-12-21" }, { shipsFrom: "2026-12-28" }, {}], HOJE), "2026-12-29");
  // Data vencida: nenhuma data, e o texto de antes fica.
  assert.equal(deliveryBy(3, [{ shipsFrom: "2026-12-10" }], HOJE), undefined);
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
  assert.match(checkout, /Goiânia\. Dia combinado pelo WhatsApp\./);
  const pickup = checkout.slice(checkout.indexOf("Goiânia. Dia combinado pelo WhatsApp.") - 400, checkout.indexOf("Goiânia. Dia combinado pelo WhatsApp."));
  assert.doesNotMatch(pickup, /Previsão/);
});
