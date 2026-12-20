import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Lote 257 C (G813, review/design.md, "Rodada (19/12): pós-compra no celular", N1). O servidor
// libera a avaliação do pedido entregue e do enviado há 7 dias. No enviado, a loja não sabe se
// o pacote chegou: nenhum texto da caixa, do botão ou da /avaliar pode dizer que foi entregue.
// Quem ainda espera fala deste pedido no WhatsApp, por botão: o número não vai em nenhum href.

process.env.NEXT_PUBLIC_GA_ID = "G-TESTE";
process.env.NODE_ENV = "production";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/link") {
      return next("next/link.js", ctx);
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (!url.endsWith(".tsx")) {
      return next(url, ctx);
    }
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

function storage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
  };
}

const opened = [];
const w = {
  location: new URL("https://www.collectatcg.com.br/pedido/0123456789abcdef"),
  localStorage: storage(),
  dataLayer: [["js"], ["config", "G-TESTE"]],
  gtag: () => {},
  open: (...a) => opened.push(a),
};
globalThis.window = w;
const measure = await import("../lib/measure.ts");
vm.runInNewContext(measure.measureBootScript(measure.measuredHosts("https://www.collectatcg.com.br"), "G-TESTE"), {
  window: w,
  URLSearchParams,
});

const { default: ReviewBox } = await import("../components/checkout/ReviewBox.tsx");
const { reviewEyebrow } = await import("../lib/avaliacoes.ts");
const { createElement } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");

const DAY = 24 * 60 * 60 * 1000;
const NUMBER = 4321;
const order = (status, extra = {}) => ({
  id: "0123456789abcdef",
  number: NUMBER,
  status,
  createdAt: new Date(Date.now() - 8 * DAY).toISOString(),
  reviewPath: "/avaliar/0123456789abcdef0123456789abcdef",
  ...extra,
});
const html = (o) => renderToStaticMarkup(createElement(ReviewBox, { order: o }));
const hrefs = (h) => [...h.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
// O que diria que o pacote chegou. A pergunta "Ainda não chegou?" do botão é a única exceção.
const SAYS_DELIVERED = /entreg|chegou|chegaram|recebid/i;

function findButton(node) {
  if (!node || typeof node !== "object") {
    return null;
  }
  if (Array.isArray(node)) {
    for (const n of node) {
      const b = findButton(n);
      if (b) {
        return b;
      }
    }
    return null;
  }
  if (node.type === "button") {
    return node;
  }
  return findButton(node.props?.children);
}

test("enviado há 7 dias: pergunta se já recebeu e mostra o botão do WhatsApp", () => {
  const h = html(order("shipped"));
  assert.ok(h.includes("<strong>Já recebeu? Conte como foi.</strong> Leva menos de 1 minuto."), h);
  assert.ok(h.includes(">AVALIAR MEU PEDIDO</a>"));
  assert.match(h, /<button type="button" class="[^"]*min-h-11[^"]*">Ainda não chegou\? Falar deste pedido no\u00a0WhatsApp<\/button>/);
  assert.ok(h.indexOf("AVALIAR MEU PEDIDO") < h.indexOf("Ainda não chegou?"), "o botão fica abaixo de AVALIAR");
  // Condição do CEO: nada diz que o pacote foi entregue.
  assert.doesNotMatch(h.replace("Ainda não chegou?", ""), SAYS_DELIVERED);
  assert.ok(!h.includes("Seu pedido chegou?"));
  // Um WhatsApp só nesta caixa, e por botão: nenhum link externo.
  assert.doesNotMatch(h, /wa\.me|whatsapp\.com/);
  assert.equal((h.match(/WhatsApp/g) ?? []).length, 1);
});

test("enviado: o número do pedido não vai em nenhum href", () => {
  const links = hrefs(html(order("shipped")));
  assert.deepEqual(links, ["/avaliar/0123456789abcdef0123456789abcdef?pedido=0123456789abcdef"]);
  for (const l of links) {
    assert.ok(!l.includes(String(NUMBER)), l);
  }
});

test("enviado: o botão mede pedido_nao_chegou e abre o WhatsApp com o número", () => {
  opened.length = 0;
  const button = findButton(ReviewBox({ order: order("shipped") }));
  assert.ok(button, "botão existe");
  button.props.onClick();
  assert.equal(opened.length, 1);
  const [url, target, features] = opened[0];
  assert.equal(new URL(url).hostname, "wa.me");
  assert.equal(new URL(url).searchParams.get("text"), `Olá! O pedido #${NUMBER} ainda não chegou.`);
  assert.equal(target, "_blank");
  assert.equal(features, "noopener,noreferrer");
  const events = w.dataLayer.filter((e) => e[0] === "event").map((e) => [e[1], e[2]]);
  assert.deepEqual(events.at(-1), ["whatsapp_contact", { origin: "pedido_nao_chegou" }]);
  // O número vai só no texto da mensagem, nunca no evento.
  assert.ok(!JSON.stringify(events).includes(String(NUMBER)));
});

test("entregue: continua igual, sem o botão novo", () => {
  const h = html(order("delivered"));
  assert.ok(h.includes("<strong>Seu pedido chegou? Conte como foi.</strong> Leva menos de 1 minuto."), h);
  assert.ok(h.includes(">AVALIAR MEU PEDIDO</a>"));
  assert.ok(!h.includes("<button"));
  assert.ok(!h.includes("Já recebeu?"));
  assert.ok(!h.includes("Ainda não chegou?"));
});

test("já avaliado ou sem link: igual nos dois, sem botão", () => {
  for (const status of ["shipped", "delivered"]) {
    assert.equal(html(order(status, { reviewed: true })), '<p class="mt-4 text-sm font-bold text-white">Obrigado pela avaliação.</p>');
    assert.equal(html(order(status, { reviewPath: undefined })), "");
    assert.equal(html(order(status, { reviewPath: "/avaliar/x" })), "");
  }
});

test("/avaliar: o selo diz AVALIAR, nunca ENTREGUE", () => {
  assert.equal(reviewEyebrow(77), "PEDIDO #77 · AVALIAR");
  const view = readFileSync(new URL("../components/avaliacoes/AvaliarView.tsx", import.meta.url), "utf8");
  assert.match(view, /<Card eyebrow=\{reviewEyebrow\(form\.pedido\)\} title="Como foi comprar na Collecta\?">/);
});

// Condição do CEO (msg 8285): a /avaliar abre também para pedido enviado, então nenhum texto
// dela afirma que o pacote foi entregue. Só sobra a tela de "ainda não chegou" (403), que nega.
test("/avaliar: nenhum texto afirma entrega (ENTREGUE, chegou, chegaram, recebido)", async () => {
  const { itemQuestion } = await import("../lib/avaliacoes.ts");
  for (const tipo of ["single", "slab", "sealed", "accessory", undefined]) {
    assert.doesNotMatch(itemQuestion(tipo), SAYS_DELIVERED, String(tipo));
  }
  assert.equal(itemQuestion("single"), "A carta está como no anúncio?");
  assert.equal(itemQuestion("sealed"), "O produto está como no anúncio?");

  // Textos da tela: o código sem comentários.
  const view = readFileSync(new URL("../components/avaliacoes/AvaliarView.tsx", import.meta.url), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
  assert.ok(view.includes(">Os itens estão como no anúncio?<"));
  assert.ok(!/ENTREGUE/.test(view), "sem ENTREGUE");
  assert.ok(!/chegaram/i.test(view), "sem chegaram");
  assert.ok(!/recebid/i.test(view), "sem recebido");
  // "chegou" só negado ("ainda não chegou"); "entregue" só no futuro ("for entregue") e no nome do evento.
  for (const m of view.matchAll(/chegou/gi)) {
    assert.match(view.slice(m.index - 10, m.index), /ainda não $/, view.slice(m.index - 40, m.index + 10));
  }
  for (const m of view.matchAll(/entregue/gi)) {
    const before = view.slice(m.index - 15, m.index);
    assert.ok(/ele for $/.test(before) || /avaliar_nao_$/.test(before), view.slice(m.index - 40, m.index + 10));
  }
});

// Lote 257 C (QA do #351): o texto do botão cabe em 2 linhas, sem palavra sozinha na 2ª,
// de 320 a 1440 px, no Chromium e no WebKit. Medido com o CSS da build; aqui fica a receita.
test("enviado: o botão do WhatsApp quebra em no máximo 2 linhas", () => {
  const h = html(order("shipped"));
  const button = h.match(/<button type="button" class="([^"]*)">([^<]*)<\/button>/);
  assert.ok(button, h);
  const [, cls, text] = button;
  // "no WhatsApp" nunca se separa: a 2ª linha tem sempre 2 palavras ou mais.
  assert.ok(text.endsWith("no\u00a0WhatsApp"), text);
  assert.equal(text.replace("\u00a0", " "), "Ainda não chegou? Falar deste pedido no WhatsApp");
  for (const c of ["min-h-11", "text-balance", "text-[13px]", "sm:text-sm"]) {
    assert.ok(cls.split(" ").includes(c), c);
  }
  // A caixa ganha 8 px de largura no celular; no computador fica igual.
  const box = h.match(/<div class="(sticker mt-4[^"]*)">/)[1].split(" ");
  assert.ok(box.includes("p-3") && box.includes("sm:p-4") && !box.includes("p-4"), box.join(" "));
});
