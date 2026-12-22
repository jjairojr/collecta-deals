import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

// G723: a 1024, o cartão dos pagos quebrava a frase no meio e deixava o "·" sozinho numa linha.
const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { Kpi } = await vite.ssrLoadModule("/src/components/ui/kpi.tsx");
const { paidWaitLine } = await vite.ssrLoadModule("/src/orderAddress.ts");
const page = readFileSync(new URL("../src/components/PedidosPage.tsx", import.meta.url), "utf8");

// Pedidos pagos de exemplo (dados inventados): serviceID -1 é retirada, como em internal/shipping/shipping.go.
const paid = (posting, pickups) => [
  ...Array.from({ length: posting }, () => ({ status: "paid", shipping: { serviceID: 1 } })),
  ...Array.from({ length: pickups }, () => ({ status: "paid", shipping: { serviceID: -1 } })),
];
const card = (props) => renderToStaticMarkup(h(Kpi, { icon: h("svg"), label: "Pagos para enviar", value: "112", ...props }));
const subOf = (html) => html.match(/<div class="(text-\[11px\][^"]*)">(.*?)<\/div><\/div><\/div>$/);
const read = (text) => text.replace(/<[^>]+>/g, "").replaceAll("\u00a0", " ");
const spansOf = (inner) => [...inner.matchAll(/<span class="([^"]*)">([^<]*)<\/span>/g)].map(([, c, t]) => [c, t.replaceAll("\u00a0", " ")]);

test("com mais de 100 pagos, o cartão quebra entre uma parte e outra e nunca corta o número (G723)", () => {
  const html = card({ sub: paidWaitLine(paid(104, 8)), subWraps: true });
  const [, classes, inner] = subOf(html);
  assert.equal(read(inner), "104 para postar · 8 para retirar", "a frase se lê como antes");
  assert.doesNotMatch(classes, /truncate/, "nada vira reticências");
  assert.deepEqual(spansOf(inner), [
    ["whitespace-nowrap lg:max-2xl:block", "104 para postar"],
    ["lg:max-2xl:hidden", " · "],
    ["whitespace-nowrap lg:max-2xl:block", "8 para retirar"],
  ], "cada parte inteira numa linha; de 1024 a 1535, uma por linha e sem o ponto");
  assert.match(html, /^<div class="[^"]*lg:max-2xl:gap-2 lg:max-2xl:pr-2/, "o cartão ganha espaço de 1024 a 1535");
});

test("uma parte só não tem ponto, e o tom do quadro continua valendo", () => {
  const html = card({ sub: paidWaitLine(paid(3, 0)), subWraps: true, className: "bg-amber-500/10" });
  const [, , inner] = subOf(html);
  assert.deepEqual(spansOf(inner), [["whitespace-nowrap lg:max-2xl:block", "3 para postar"]]);
  assert.match(html, /^<div class="[^"]*lg:max-2xl:pr-2 bg-amber-500\/10"/, "o tom vem por último");
});

test("os outros cartões, sem subWraps, seguem numa linha com reticências, mesmo com ponto na frase", () => {
  const html = card({ sub: "já postados · 3 entregues" });
  const [, classes, inner] = subOf(html);
  assert.equal(inner, "já postados · 3 entregues");
  assert.match(classes, /\btruncate\b/);
  assert.doesNotMatch(html, /lg:max-2xl/, "o cartão não muda");
});

test("a tela dos pedidos pede a quebra só no cartão dos pagos", () => {
  assert.match(page, /sub=\{paidWaitLine\(orders\)\}\s*subWraps\s*\/>/);
  assert.equal(page.match(/\bsubWraps\b/g)?.length, 1);
});
