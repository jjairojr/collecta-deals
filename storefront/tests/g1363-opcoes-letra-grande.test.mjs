import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

registerHooks({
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

// G1363 (design.md "G1363", Designer 27/12): com letra 200% ou zoom 150%, as opções de "Como
// receber" e "Forma de pagamento" passavam da borda do grupo, e título, horário e preço vazavam
// do cartão. A coluna do grupo nunca passa da largura dele, e com letra grande (cartão abaixo de
// 12em) o cartão empilha: círculo, texto embaixo, preço embaixo sem o recuo. Com letra 100% o
// cartão tem 232 px a 320 e 272 px a 360, acima de 12em (192 px): nada muda.

const { ChoiceCard } = await import("../components/checkout/steps.tsx");
const { default: StoreHoursInline } = await import("../components/chrome/StoreHoursInline.tsx");
const { STORE_HOURS_PARTS } = await import("../lib/store.ts");

const view = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8");
const classesDe = (html, re) => (html.match(re)?.[1] ?? "").split(/\s+/).filter(Boolean);

const cartao = (props = {}) =>
  renderToStaticMarkup(
    createElement(ChoiceCard, {
      title: "Retirar em Goiânia-GO",
      lines: ["Seg a sex, 13h às 20h"],
      price: "R$ 6.939,17",
      selected: false,
      onSelect: () => {},
      ...props,
    }),
  );

test("G1363.1 os 2 grupos têm a coluna presa à largura do grupo", () => {
  for (const [nome, gap] of [["Como receber", "gap-[9px]"], ["Forma de pagamento", "gap-3"]]) {
    const re = new RegExp(`<div className="([^"]*)" role="radiogroup" aria-label="${nome}">`);
    const classes = classesDe(view, re);
    assert.deepEqual(classes, ["grid", "grid-cols-[minmax(0,1fr)]", gap], nome);
  }
  assert.equal(view.split('role="radiogroup"').length, 3, "só os 2 grupos");
});

test("G1363.2 o cartão é o container, e texto e preço empilham só abaixo de 12em", () => {
  for (const html of [cartao(), cartao({ selected: true }), cartao({ details: "x" })]) {
    const botao = classesDe(html, /<button type="button" role="radio"[^>]*class="([^"]*)"/);
    assert.ok(botao.includes("@container"), botao.join(" "));
    const texto = classesDe(html, /<span class="(min-w-0 flex-1[^"]*)"><span class="block font-pixel/);
    assert.deepEqual(texto, ["min-w-0", "flex-1", "@max-[12em]:basis-full"]);
    const preco = classesDe(html, /<span data-preco-escolha="[^"]*" class="([^"]*)"/);
    assert.deepEqual(preco, [
      "flex", "shrink-0", "flex-col", "items-end",
      "max-[399px]:basis-full", "max-[399px]:items-start", "max-[399px]:pl-9", "@max-[12em]:pl-0",
    ]);
  }
});

test("G1363.3 com letra 100% nada muda: nenhuma classe nova sem a variante de 12em", () => {
  const html = cartao();
  const texto = classesDe(html, /<span class="(min-w-0 flex-1[^"]*)"><span class="block font-pixel/);
  assert.ok(!texto.includes("basis-full"), "basis-full sem variante desce o texto com letra 100%");
  const preco = classesDe(html, /<span data-preco-escolha="[^"]*" class="([^"]*)"/);
  assert.ok(!preco.includes("pl-0"));
  // O texto e o preço do cartão são os mesmos.
  assert.ok(html.includes("R$ 6.939,17") && html.includes("Seg a sex, 13h às 20h"));
});

test("G1363.4 o horário quebra dentro da parte só abaixo de 12em, sem partir em 2 spans", () => {
  for (const capital of [false, true]) {
    const html = renderToStaticMarkup(createElement(StoreHoursInline, { capital }));
    const spans = [...html.matchAll(/<span class="([^"]*)">/g)].map((m) => m[1]);
    assert.equal(spans.length, STORE_HOURS_PARTS.length, "1 span por parte");
    for (const c of spans) assert.equal(c, "whitespace-nowrap @max-[12em]:whitespace-normal");
    const texto = html.replace(/<[^>]+>/g, "");
    const esperado = STORE_HOURS_PARTS.join("; ");
    assert.equal(texto, capital ? esperado[0].toUpperCase() + esperado.slice(1) : esperado);
  }
});
