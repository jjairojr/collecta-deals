import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { default: CostSavedNotice, NoticeStack, undoCost } = await vite.ssrLoadModule("/src/components/CostSavedNotice.tsx");

const saved = { id: "t1", name: "Annihilape", traits: "041 · PBL · Reverse Foil · Inglês", unitBRL: 890 };
const html = renderToStaticMarkup(h(NoticeStack, null, h(CostSavedNotice, { saved, onExpired: () => {}, onUndone: async () => {} })));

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

test("2 custos salvos: 2 avisos, cada um com o próprio Desfazer", () => {
  const other = { id: "t2", game: "pokemon", name: "Slowpoke", traits: "079/198 · EXA", unitBRL: 5 };
  const two = renderToStaticMarkup(
    h(
      NoticeStack,
      null,
      h(CostSavedNotice, { saved, onExpired: () => {}, onUndone: async () => {} }),
      h(CostSavedNotice, { saved: other, onExpired: () => {}, onUndone: async () => {} }),
    ),
  );
  assert.equal(two.split(">Desfazer</button>").length - 1, 2);
  assert.equal(two.split("Custo salvo:").length - 1, 2);
});

test("Desfazer zera o custo só daquele item, no jogo dele", async () => {
  const calls = [];
  globalThis.window = { location: { origin: "http://x" } };
  globalThis.fetch = async (url, init) => {
    calls.push([init.method, url, init.body]);
    return new Response("{}", { headers: { "Content-Type": "application/json" } });
  };
  await undoCost({ id: "t2", game: "pokemon", name: "Slowpoke", unitBRL: 5 });
  assert.equal(calls.length, 1);
  const [method, url, body] = calls[0];
  assert.equal(method, "PUT");
  assert.match(url, /^\/api\/trades\/t2\?/);
  assert.equal(new URL(url, "http://x").searchParams.get("game"), "pokemon");
  assert.deepEqual(JSON.parse(body), { buyBRL: 0 });
});
