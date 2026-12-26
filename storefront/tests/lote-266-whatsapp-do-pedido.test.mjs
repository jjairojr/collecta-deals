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
  // G1322: o ponto final fica preso a "WhatsApp", fora do sublinhado e com a cor da frase.
  assert.match(jaPaguei, /\{CHECK_HELP\[answer \?\? "none"\]\} <TalkButton number=\{number\} kind="paguei" origin="pedido_paguei" className="cursor-pointer font-bold text-white underline underline-offset-4" > \{\/\*[^]*?\*\/\} fale com a gente no\{" "\} <span className="whitespace-nowrap"> WhatsApp<span aria-hidden className="inline-block font-normal text-muted">\.<\/span> <\/span> <\/TalkButton> <\/p>/);
  assert.doesNotMatch(jaPaguei, /WhatsAppLink|STORE_WHATSAPP_URL/);
  // Todo "Já paguei" leva o número (4 na main, 5 com o #320, que soma o do Pix vencido).
  const usos = tela.match(/<AlreadyPaid\b/g).length;
  assert.ok(usos >= 4);
  assert.equal(tela.match(/<AlreadyPaid number=\{order\.number\} checking=/g).length, usos);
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

const { orderSituation, talkButtonFits, textTalks } = await import("../lib/order-situation.ts");
const correios = { serviceID: 1, serviceName: "PAC", company: "Correios" };
const retirada = { serviceID: -1, serviceName: "Retirada", company: "Collecta" };
const convite = "/avaliar/" + "a".repeat(32);
const tem = (status, shipping, extra = {}) => {
  const order = { status, shipping, number: 4321, lines: [], firstName: "Ana", ...extra };
  return talkButtonFits(order, orderSituation(order));
};

test("G710: o botão de baixo entra no pago e no enviado, nunca com outro WhatsApp na tela", () => {
  assert.equal(tem("paid", correios), true, "pago");
  assert.equal(tem("shipped", correios), true, "enviado sem convite");
  assert.equal(tem("shipped", correios, { reviewed: true, reviewPath: convite }), true, "enviado já avaliado");
  assert.equal(tem("shipped", correios, { reviewPath: "/avaliar/xyz" }), true, "convite inválido não aparece");
  // Com o convite, o enviado tem o "Ainda não chegou?" (lote 257 C, #351).
  assert.equal(tem("shipped", correios, { reviewPath: convite }), false, "enviado com convite");
  // A frase do entregue e as da retirada já têm o WhatsApp.
  assert.equal(tem("delivered", correios), false, "entregue");
  assert.equal(tem("delivered", correios, { reviewPath: convite }), false, "entregue com convite");
  // Na retirada, o WhatsApp fica na frase ou no "Onde retirar" (AVISAR QUE VOU BUSCAR).
  assert.equal(tem("paid", retirada), false, "retirada paga");
  assert.equal(tem("shipped", retirada), false, "retirada marcada como enviada");
  assert.equal(tem("delivered", retirada), false, "retirado");
  assert.equal(textTalks(["a", { strong: "b" }]), false);
  assert.equal(textTalks(["a", { whatsapp: "WhatsApp" }]), true);
});

test("G710: o convite tem a mesma regra do ReviewBox", () => {
  const lib = readFileSync(new URL("../lib/order-situation.ts", import.meta.url), "utf8");
  const regra = lib.match(/const REVIEW_PATH = (\/.*\/);/)[1];
  let box;
  try {
    box = readFileSync(new URL("../components/checkout/ReviewBox.tsx", import.meta.url), "utf8");
  } catch {
    box = fonte.slice(fonte.indexOf("function ReviewBox("));
  }
  assert.ok(box.includes(`${regra}.test(path)`), regra);
});

test("G710: pago, enviado e entregue falam deste pedido, por botão", () => {
  const pago = trecho('case "paid":', 'case "vault":');
  assert.match(pago, /<SituationText parts=\{situation\.text\} number=\{order\.number\} \/>/);
  assert.match(
    pago,
    /<OrderLines order=\{order\} sent=\{situation\.sent\} \/> \{talkButtonFits\(order, situation\) && <TalkButton number=\{order\.number\} kind="pedido" origin="pedido" \/>\} <Actions primary=\{\{ href: "\/singles", label: "CONTINUAR COMPRANDO" \}\} \/>/,
  );
  const frase = trecho("function SituationText(", "function ReviewBox(");
  assert.match(frase, /<TalkButton key=\{i\} number=\{number\} kind="pedido" origin="pedido" className="cursor-pointer font-bold text-white underline underline-offset-4" > \{part\.whatsapp\} <\/TalkButton>/);
  assert.doesNotMatch(frase, /WhatsAppLink|STORE_WHATSAPP_URL/);
});

test("G814: pedido não encontrado tem o WhatsApp logo depois de VOLTAR PARA A LOJA", () => {
  const tela814 = trecho('if (phase === "missing") {', 'if (phase === "unreachable") {');
  assert.ok(tela814.includes("Esse link não corresponde a nenhum pedido. Se você acabou de pagar, fale com a gente no WhatsApp e mande o comprovante."));
  assert.match(
    tela814,
    /<Actions primary=\{\{ href: "\/", label: "VOLTAR PARA A LOJA" \}\}> <WhatsAppLink href=\{NOT_FOUND_WHATSAPP_URL\} origin="pedido_nao_encontrado" className=\{`\$\{TEXT_LINK\} text-brand-soft`\} > Falar no WhatsApp <\/WhatsAppLink> <\/Actions>/,
  );
  assert.ok(tela.includes('const NOT_FOUND_WHATSAPP_URL = whatsappURL("Olá! Paguei um pedido no site e o link dele não abre. Vou mandar o comprovante.");'));
  // O Actions põe a ação extra depois das outras, na mesma linha.
  const acoes = trecho("function Actions(", "</div> ); }");
  assert.ok(acoes.indexOf("{secondary && (") < acoes.indexOf("{children}"));
  assert.match(acoes, /<div className="mt-6 flex flex-wrap items-center gap-4">/);
});
