import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1364 (design.md "G1364", Designer 27/12): na tela do pedido, com letra grande, a arte (92x128)
// ao lado deixava o nome com 7 px a 320 com zoom 150% (43 linhas). Com a lista abaixo de 12em, a
// arte vai para cima do nome, do mesmo tamanho. A lista tem text-sm: 12em são 168 px com letra
// 100%, e ela tem 232 px a 320 e 272 px a 360. Com letra 100% nada muda.

const view = readFileSync(new URL("../components/checkout/OrderStatusView.tsx", import.meta.url), "utf8");
const trecho = (de, ate) => {
  const i = view.indexOf(de);
  assert.ok(i >= 0, de);
  return view.slice(i, view.indexOf(ate, i));
};
const linhas = trecho("function OrderLines(", "\n}\n");
const novamente = trecho("function AgainLines(", "\n}\n");
const arte = trecho("function LineArt(", "\n}\n");
const classesDe = (src, re) => (src.match(re)?.[1] ?? "").split(/\s+/).filter(Boolean);

test("G1364.1 a lista do pedido é o container, e a linha empilha só abaixo de 12em", () => {
  assert.deepEqual(classesDe(linhas, /<ul className="([^"]*)">\s*\{order\.lines\.map/), ["@container", "space-y-3", "text-sm"]);
  assert.deepEqual(classesDe(linhas, /<li key=\{`\$\{l\.name\}-\$\{i\}`\} className="([^"]*)">/), [
    "flex",
    "items-center",
    "gap-4",
    "@max-[12em]:flex-col",
    "@max-[12em]:items-start",
  ]);
});

test("G1364.2 com letra 100% nada muda: sem flex-col nem items-start fora da variante", () => {
  const li = classesDe(linhas, /<li key=\{`\$\{l\.name\}-\$\{i\}`\} className="([^"]*)">/);
  assert.ok(!li.includes("flex-col") && !li.includes("items-start"), li.join(" "));
  assert.ok(li.includes("items-center"));
});

test("G1364.3 a arte fica 92x128: sem a arte small na tela do pedido, e LineArt igual", () => {
  const usos = linhas.match(/<LineArt[\s\S]*?\/>/g) ?? [];
  assert.equal(usos.length, 1);
  assert.ok(!/\bsmall\b/.test(usos[0]), usos[0]);
  assert.match(arte, /const size = small \? "h-\[67px\] w-12 sm:h-32 sm:w-\[92px\]" : "h-32 w-\[92px\]";/);
  assert.match(arte, /width=\{92\}\s*height=\{128\}/);
});

test("G1364.4 o comprar de novo (AgainLines) não muda", () => {
  assert.ok(!novamente.includes("@container") && !novamente.includes("@max-["), "AgainLines sem as classes novas");
  assert.match(novamente, /<ul className="space-y-3 text-sm">/);
  // Só a lista do pedido ganhou as classes.
  assert.equal(view.split("@container").length, 2);
  assert.equal(view.split("@max-[12em]:").length, 3);
});
