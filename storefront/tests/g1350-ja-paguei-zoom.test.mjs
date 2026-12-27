import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import "./hooks.mjs";

// G1350 (design.md "G1350"): com zoom alto (menos de 260 px de CSS) o JA PAGUEI do Pix vencido
// saía do botão. A margem do Shell e do card cedem espaço e o botão cresce com o texto.
// Só abaixo de 260 px: em 320 px ou mais de CSS nada muda.
const view = readFileSync(new URL("../components/checkout/OrderStatusView.tsx", import.meta.url), "utf8");
const trecho = (de, ate) => {
  const i = view.indexOf(de);
  assert.ok(i >= 0, de);
  const j = view.indexOf(ate, i);
  assert.ok(j > i, ate);
  return view.slice(i, j);
};
const classes = (s) => s.trim().split(/\s+/);

test("G1350: o Shell dá espaço abaixo de 260 px, no Container e no card", () => {
  const shell = trecho("function Shell(", "\n}\n");
  const cont = shell.match(/<Container narrow className="([^"]*)">/);
  assert.ok(cont, "Container do Shell");
  assert.deepEqual(classes(cont[1]), ["py-12", "max-sm:py-6", "max-[259px]:px-2"]);
  const card = shell.match(/className=\{`sticker sticker-5 ([^$`]*)\$\{/);
  assert.ok(card, "card do Shell");
  assert.deepEqual(classes(card[1]), ["mx-auto", "max-w-2xl", "rounded-[18px]", "p-6", "sm:p-9", "max-[259px]:px-3"]);
});

test("G1350: o JA PAGUEI cresce com o texto e perde margem só abaixo de 260 px (letra 200% a 320 igual à #690)", () => {
  const bloco = trecho("function AlreadyPaid(", "const TALK_BUTTON");
  const botoes = bloco.match(/<button[\s\S]*?<\/button>/g) ?? [];
  assert.equal(botoes.length, 1, "1 botão só no AlreadyPaid");
  const botao = botoes[0];
  const cls = botao.match(/className="([^"]*)"/);
  assert.ok(cls);
  assert.deepEqual(classes(cls[1]), [
    "arcade-press", "sticker", "min-h-[48px]", "w-full", "rounded-[10px]", "bg-royal", "px-5",
    "font-pixel", "text-[10px]", "text-white", "disabled:cursor-wait", "disabled:opacity-60", "max-[259px]:min-w-min", "max-[259px]:px-2",
    "sm:w-auto", "[--sh:4px]",
  ]);
  // Texto, ordem e ação não mudam.
  assert.match(botao, /onClick=\{onClick\}\s*disabled=\{checking\}/);
  assert.match(botao, /\{checking \? "CONFERINDO\.\.\." : "JA PAGUEI, ATUALIZAR"\}/);
});

test("G1350: a variante é sempre max-[259px], nunca uma que valha em 320 px", () => {
  const usos = view.match(/max-\[\d+px\]:/g) ?? [];
  assert.deepEqual(usos, ["max-[259px]:", "max-[259px]:", "max-[259px]:", "max-[259px]:"]);
});
