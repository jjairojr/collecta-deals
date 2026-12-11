import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { StaleContext } = await vite.ssrLoadModule("/src/staleList.ts");
const { default: StaleNotice } = await vite.ssrLoadModule("/src/components/StaleNotice.tsx");
const { Button } = await vite.ssrLoadModule("/src/components/ui/button.tsx");

const item = (stale) =>
  renderToStaticMarkup(
    h(
      StaleContext.Provider,
      { value: stale },
      h(Button, null, "Vender"),
      h(Button, { whileStale: true }, "Fechar"),
      h(StaleNotice, { at: "item-1" }),
      h(StaleNotice, { at: "item-2" }),
    ),
  );
const disabled = (html, label) => new RegExp(`<button[^>]*\\sdisabled=""[^>]*>(<svg.*?</svg>)?${label}</button>`).test(html);

test("lista velha: avisa só no item gravado, desliga Vender e deixa atualizar e fechar", () => {
  const html = item({ at: "item-1", refresh: async () => {} });
  assert.equal(html.split("A gravação entrou, mas a lista está desatualizada.").length - 1, 1);
  assert.ok(disabled(html, "Vender"));
  assert.ok(!disabled(html, "Fechar"));
  assert.match(html, /Atualizar a lista/);
  assert.ok(!disabled(html, "Atualizar a lista"));
});

test("lista em dia: sem aviso e com Vender ligado", () => {
  const html = item(null);
  assert.doesNotMatch(html, /desatualizada/);
  assert.ok(!disabled(html, "Vender"));
});
