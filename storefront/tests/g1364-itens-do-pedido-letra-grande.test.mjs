import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1364 (design.md "G1364", Designer 27/12): na tela do pedido, com letra grande, a arte (92x128)
// ao lado deixava o nome com 7 px a 320 com zoom 150% (43 linhas). Com a lista abaixo de 12em, a
// arte vai para cima do nome, do mesmo tamanho. A lista tem text-sm: 12em são 168 px com letra
// 100%, e ela tem 232 px a 320 e 272 px a 360. Com letra 100% nada muda.
// Junção com a G1350B (ACEITE-LOTE-2 1a5070a3, design.md "G1364 × G1350B"): o padding menor de
// max-[259px] deixa a lista com 190 px a 360 com zoom 150%, acima de 12em. O limite vira 15em.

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

test("G1364.1 a lista do pedido é o container, e a linha empilha só abaixo de 15em", () => {
  assert.deepEqual(classesDe(linhas, /<ul className="([^"]*)">\s*\{order\.lines\.map/), ["@container", "space-y-3", "text-sm"]);
  assert.deepEqual(classesDe(linhas, /<li key=\{`\$\{l\.name\}-\$\{i\}`\} className="([^"]*)">/), [
    "flex",
    "items-center",
    "gap-4",
    "@max-[15em]:flex-col",
    "@max-[15em]:items-start",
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
  assert.equal(view.split("@max-[15em]:").length, 3);
});

// Larguras da lista (ul) medidas pelo QA no head 1a5070a3be27, com a G1350B (laudo
// ACEITE-LOTE-2-1a5070a3be27-qa.md e design.md "G1364 × G1350B"). O em do container é o text-sm.
const EM = 14;
const AO_LADO = { "320 a 100%": 222, "360 a 100%": 262, "390 a 100%": 292, "1440 a 100%": 590 };
const EM_CIMA = { "360 zoom 150%": 190, "320 zoom 150%": 163, "320 zoom 200%": 110, "360 zoom 200%": 130 };

test("G1364.5 o limite: a 360 com zoom 150% empilha, e a 100% fica ao lado como na main", () => {
  const li = classesDe(linhas, /<li key=\{`\$\{l\.name\}-\$\{i\}`\} className="([^"]*)">/);
  const ems = li.map((c) => c.match(/^@max-\[(\d+(?:\.\d+)?)em\]:/)?.[1]).filter(Boolean).map(Number);
  assert.equal(ems.length, 2);
  assert.equal(new Set(ems).size, 1, "as 2 variantes no mesmo limite");
  // No Tailwind 4, @max-[Nem] liga com a lista menor que N em.
  const limite = ems[0] * EM;
  for (const [perfil, largura] of Object.entries(EM_CIMA)) {
    assert.ok(largura < limite, `${perfil}: ${largura} px < ${limite} px, arte em cima`);
  }
  for (const [perfil, largura] of Object.entries(AO_LADO)) {
    assert.ok(largura >= limite, `${perfil}: ${largura} px >= ${limite} px, arte ao lado como na main`);
  }
});
