// Lote 266: o WhatsApp da página do pedido leva o número do pedido na frase, sempre por
// botão. O número nunca entra num href nem na origem da medição (o GA4 grava os dois).
import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { openOrderMessage, openOrderWhatsApp, orderMessage } = await import("../lib/whatsapp.ts");
const fonte = readFileSync(new URL("../components/checkout/OrderStatusView.tsx", import.meta.url), "utf8");
const tela = fonte.replace(/\s+/g, " ");
const trecho = (de, ate) => tela.slice(tela.indexOf(de), tela.indexOf(ate, tela.indexOf(de)));

function abre(fn) {
  let aberto;
  globalThis.window = { open: (...a) => (aberto = a) };
  fn();
  delete globalThis.window;
  return aberto;
}

test("G815: as frases do Designer, com o número, abertas em janela nova", () => {
  const frases = {
    paguei: "Olá! Paguei o pedido #4321 e a página não atualizou.",
    banco: "Olá! O banco pediu para confirmar o pagamento do pedido #4321.",
    analise: "Olá! O pagamento do pedido #4321 está em análise.",
    pedido: "Olá! Quero falar do pedido #4321.",
  };
  for (const [kind, frase] of Object.entries(frases)) {
    assert.equal(orderMessage(4321, kind), frase, kind);
    const aberto = abre(() => openOrderMessage(4321, kind));
    assert.equal(new URL(aberto[0]).searchParams.get("text"), frase, kind);
    assert.match(aberto[0], /^https:\/\/wa\.me\/\d+\?text=/);
    assert.deepEqual(aberto.slice(1), ["_blank", "noopener,noreferrer"]);
  }
  // O botão do pedido encerrado continua com a mesma frase.
  assert.equal(new URL(abre(() => openOrderWhatsApp(4321))[0]).searchParams.get("text"), frases.pedido);
});

test("G815: o botão é <button> com a medição sem número", () => {
  const botao = trecho("function TalkButton(", "function SituationText(");
  assert.match(botao, /<button type="button" onClick=\{\(\) => \{ trackWhatsAppContact\(origin\); openOrderMessage\(number, kind\); \}\}/);
  assert.match(botao, /children = "Falar deste pedido no WhatsApp"/);
  assert.match(tela, /const TALK_BUTTON = "mt-4 inline-flex cursor-pointer min-h-11 items-center text-sm font-bold text-white underline underline-offset-4";/);
  // Toda origem de medição desta tela é um texto fixo.
  for (const m of tela.matchAll(/origin=(\{[^}]*\}|"[^"]*")/g)) {
    assert.match(m[1], /^"[a-z_]+"$/, m[0]);
  }
  for (const m of tela.matchAll(/trackWhatsAppContact\(([^)]*)\)/g)) {
    assert.match(m[1], /^("[a-z_]+"|origin)$/, m[0]);
  }
});

test("G815: Já paguei, banco e em análise falam deste pedido", () => {
  const jaPaguei = trecho("function AlreadyPaid(", "const TALK_BUTTON");
  assert.match(jaPaguei, /\{CHECK_HELP\[answer \?\? "none"\]\} <TalkButton number=\{number\} kind="paguei" origin="pedido_paguei" className="cursor-pointer font-bold text-white underline underline-offset-4" > fale com a gente no WhatsApp <\/TalkButton> \./);
  assert.doesNotMatch(jaPaguei, /WhatsAppLink|STORE_WHATSAPP_URL/);
  assert.equal(tela.match(/<AlreadyPaid number=\{order\.number\} checking=/g).length, 4);
  assert.doesNotMatch(tela, /<AlreadyPaid checking=/);

  const banco = trecho("if (bank) {", "if (confirming) {");
  assert.match(banco, /<OrderLines order=\{order\} \/> <TalkButton number=\{order\.number\} kind="banco" origin="pedido_banco" \/> <\/Shell>/);
  const analise = trecho("if (confirming) {", 'if (pix.kind === "pay") {');
  assert.match(analise, /<OrderLines order=\{order\} \/> <TalkButton number=\{order\.number\} kind="analise" origin="pedido_analise" \/> <\/Shell>/);
  for (const t of [banco, analise]) {
    assert.doesNotMatch(t, /WhatsAppLink|STORE_WHATSAPP_URL/);
  }
  // O que fica igual.
  assert.ok(tela.includes('{checking ? "CONFERINDO..." : "JA PAGUEI, ATUALIZAR"}'));
});

// A expressão de cada href (href={...} no JSX e href: ... nos objetos do Actions).
function hrefs(texto) {
  const out = [];
  for (const m of texto.matchAll(/href(=\{|: )/g)) {
    let i = m.index + m[0].length;
    let fundo = m[1] === "={" ? 1 : 0;
    const de = i;
    for (; i < texto.length; i++) {
      const c = texto[i];
      if (c === "{" || c === "(") fundo++;
      if (c === "}" || c === ")") {
        if (fundo === 0) break;
        fundo--;
        if (fundo === 0 && m[1] === "={") break;
      }
      if (c === "," && fundo === 0) break;
    }
    out.push(texto.slice(de, i).trim());
  }
  return out;
}

test("nenhum href da tela leva o número do pedido", () => {
  const lista = hrefs(tela);
  assert.ok(lista.length >= 15, `achei ${lista.length}`);
  assert.ok(lista.includes("STORE_WHATSAPP_URL"));
  for (const h of lista) {
    assert.doesNotMatch(h, /number|#\$\{/, h);
  }
  for (const m of tela.matchAll(/whatsappURL\(([^)]*)\)/g)) {
    assert.match(m[1], /^"[^"$#]*"$/, m[0]);
  }
});
