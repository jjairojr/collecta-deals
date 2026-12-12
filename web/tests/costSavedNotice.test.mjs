import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { default: CostSavedNotice, NoticeStack } = await vite.ssrLoadModule("/src/components/CostSavedNotice.tsx");

const saved = { id: "t1", name: "Annihilape", traits: "041 · PBL · Reverse Foil · Inglês", unitBRL: 890 };
const html = renderToStaticMarkup(h(NoticeStack, null, h(CostSavedNotice, { saved, onUndone: async () => {} })));

test("o aviso flutua no canto de baixo, fora do fluxo da página", () => {
  const stack = html.match(/^<div class="([^"]*)"/)[1].split(" ");
  for (const cls of ["fixed", "inset-x-4", "bottom-4", "z-[45]", "flex-col", "gap-2", "sm:left-auto", "sm:w-[28rem]"]) {
    assert.ok(stack.includes(cls), `falta ${cls}`);
  }
  assert.doesNotMatch(html, /sticky/);
});

test("Desfazer é um botão de contorno, à direita do texto", () => {
  const button = html.match(/<button[^>]*>Desfazer<\/button>/);
  assert.ok(button, "sem botão Desfazer");
  assert.match(button[0], /bg-transparent/);
  assert.ok(html.indexOf("Custo salvo:") < html.indexOf(">Desfazer<"));
});
