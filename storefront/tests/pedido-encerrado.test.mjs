import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { openOrderWhatsApp } = await import("../lib/whatsapp.ts");
const le = (p) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\s+/g, " ");
const tela = le("../components/checkout/OrderStatusView.tsx");
const encerrado = tela.slice(tela.indexOf('case "refunded":'), tela.indexOf('case "oversold":'));

test("pedido encerrado tem tela própria, sem dizer que o valor voltou", () => {
  for (const t of [
    "ENCERRADO",
    "Pedido encerrado",
    "Se algum valor ainda não voltou para você, fale com a gente pelo WhatsApp.",
    "FALAR NO WHATSAPP",
    "Voltar para a loja",
  ]) {
    assert.ok(encerrado.includes(t), t);
  }
  const lido = encerrado.replace(/\/\/.*?<Shell/, "<Shell");
  assert.doesNotMatch(lido, /estorn|devolvid|cancelad|conferindo|Recebemos/i);
  assert.match(tela, /case "oversold": return \( <Shell title="Estamos conferindo seu pedido"/);
  assert.match(le("../app/conta/pedidos/page.tsx"), /refunded: "ENCERRADO"/);
});

test("o botão fica antes da lista, e a lista não mostra data de envio", () => {
  assert.ok(encerrado.indexOf("FALAR NO WHATSAPP") < encerrado.indexOf("<OrderLines order={order} closed />"));
  assert.ok(tela.includes("{l.shipsFrom && !closed && ("));
});

test("o WhatsApp leva só o número do pedido, por botão: link externo vai para o GA4", () => {
  let aberto;
  globalThis.window = { open: (...a) => (aberto = a) };
  openOrderWhatsApp(1234);
  assert.equal(new URL(aberto[0]).searchParams.get("text"), "Olá! Quero falar do pedido #1234.");
  assert.deepEqual(aberto.slice(1), ["_blank", "noopener,noreferrer"]);
  assert.match(encerrado, /<button type="button" onClick=\{\(\) => \{ trackWhatsAppContact\("pedido_encerrado"\); openOrderWhatsApp\(order\.number\);/);
  assert.doesNotMatch(encerrado, /wa\.me|whatsappURL|WhatsAppLink/);
});
