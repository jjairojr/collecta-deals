import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { creditKey, isHigh, tapCredit, READ_MS } = await vite.ssrLoadModule("/src/highCredit.ts");
const { soldNote } = await vite.ssrLoadModule("/src/soldNote.ts");
const { EnterForm, Missing } = await vite.ssrLoadModule("/src/components/ui/enter-form.tsx");
const { Button } = await vite.ssrLoadModule("/src/components/ui/button.tsx");

const buy = (cents) => ({ kind: "PURCHASE", cents, reason: "compra no balcão" });
const adjust = (amount) => ({ kind: "ADJUST", amount, reason: "correção" });
// O toLocaleString separa "R$" do valor com espaço que não quebra.
const plain = (text) => text.replace(/\u00a0/g, " ");

test("valor alto: acima de R$ 1.000 na compra e de 10.000 Collectas no ajuste, para mais ou para menos", () => {
  assert.ok(!isHigh(buy(8_100)));
  assert.ok(!isHigh(buy(100_000)));
  assert.ok(isHigh(buy(100_001)));
  assert.ok(isHigh(buy(810_000)));
  assert.ok(!isHigh(adjust(10_000)));
  assert.ok(isHigh(adjust(10_001)));
  assert.ok(isHigh(adjust(-10_001)));
});

test("valor alto só lança no segundo toque, e só para o mesmo jogador e valor", () => {
  const high = buy(810_000);
  const key = creditKey("bia", high);
  assert.equal(tapCredit(buy(8_100), creditKey("bia", buy(8_100)), null, 0), "send");
  assert.equal(tapCredit(high, key, null, 0), "ask");
  const asked = { key, at: 0 };
  assert.equal(tapCredit(high, key, asked, READ_MS - 1), "ignore", "dois toques seguidos são um só");
  assert.equal(tapCredit(high, key, asked, READ_MS), "send");
  assert.equal(tapCredit(high, creditKey("ana", high), asked, READ_MS), "ask");
  const other = buy(910_000);
  assert.equal(tapCredit(other, creditKey("bia", other), asked, READ_MS), "ask");
  const points = adjust(810_000);
  assert.equal(tapCredit(points, creditKey("bia", points), asked, READ_MS), "ask", "compra conferida não vale para ajuste");
  const reworded = { ...high, reason: "compra com desconto" };
  assert.equal(tapCredit(reworded, creditKey("bia", reworded), asked, READ_MS), "send");
});

test("a linha da venda diz quantas, o quê, por quanto e por onde", () => {
  const sale = { name: "(PT-BR) Blister Triplo Megaevolução 4 Escuridão Absoluta", units: 1, total: 39.9, currency: "BRL", exit: { kind: "sale", channel: "balcao" } };
  assert.equal(plain(soldNote(sale)), "Vendido: 1 × (PT-BR) Blister Triplo … 4 Escuridão Absoluta por R$ 39,90 · Balcão.");
  assert.equal(plain(soldNote({ ...sale, name: "Luffy", traits: "OP01-001 Parallel EN" })), "Vendido: 1 × Luffy OP01-001 Parallel EN por R$ 39,90 · Balcão.");
  assert.equal(plain(soldNote({ ...sale, name: "Luffy", units: 3, total: 1250 })), "Vendido: 3 × Luffy por R$ 1.250,00 · Balcão.");
  assert.equal(soldNote({ ...sale, name: "Luffy", currency: "USD", exit: { kind: "sale", channel: "outros" } }), "Vendido: 1 × Luffy por $39.90 · Outros.");
  assert.equal(soldNote({ ...sale, name: "Luffy", units: 2, total: 0, exit: { kind: "writeOff", reason: "brinde" } }), "Baixa sem venda: 2 × Luffy · Brinde.");
});

test("dentro do formulário só o botão de gravar envia", () => {
  const html = renderToStaticMarkup(
    h(EnterForm, { onSubmit() {} }, h(Button, null, "Cancelar"), h(Button, { type: "submit", disabled: true }, "Vender"), h(Missing, null, "preço de venda"), h(Missing, null, null)),
  );
  assert.match(html, /<button type="button"[^>]*>Cancelar/);
  assert.match(html, /<button type="submit"[^>]*disabled=""[^>]*>Vender/);
  assert.equal(html.split("Falta:").length - 1, 1);
  assert.match(html, /Falta: preço de venda</);
});
