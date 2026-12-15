import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Lote 216 (G692): com a retirada marcada, o checkout diz "Goiânia-GO" até o fim. Só texto.
registerHooks({
  resolve(spec, ctx, next) {
    return next(/^next\/(link|navigation|headers|image|dynamic|script)$/.test(spec) ? `${spec}.js` : spec, ctx);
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
const React = (await import("react")).default;
const { renderToStaticMarkup } = await import("react-dom/server");
const { moneyLines, shippingLabel } = await import("../components/checkout/CheckoutView.tsx");
const { PICKUP_TIER } = await import("../lib/checkout.ts");
const tela = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8");

const html = (no) => renderToStaticMarkup(React.createElement("p", null, no));
const frete = (...args) => html(moneyLines(18990, ...args).slice(1));
const PAC = { serviceID: 1, company: "Correios", name: "PAC", priceBRL: 28.82, deliveryDays: 8 };

test("Pagamento: a retirada diz a cidade, e só quebra entre \"em\" e \"Goiânia-GO\"", () => {
  assert.equal(
    frete(0, true),
    '<p><span class="whitespace-nowrap">+ retirada em</span> <span class="whitespace-nowrap">Goiânia-GO, grátis</span></p>',
  );
  // O valor dos itens não muda com a retirada.
  assert.equal(html(moneyLines(18990, 0, true)[0]), html(moneyLines(18990, 0)[0]));
});

test("Pagamento: envio pago, envio grátis, juntar e sem escolha ficam como eram", () => {
  const linha = (t) => `<p><span class="whitespace-nowrap">${t}</span></p>`;
  assert.equal(frete(2882), linha("+ frete R$\u00a028,82"));
  assert.equal(frete(0), linha("+ frete grátis"));
  assert.equal(frete(0, false), linha("+ frete grátis"));
  for (const nada of [undefined, null]) {
    assert.equal(moneyLines(18990, nada).length, 1);
    assert.equal(moneyLines(18990, nada, true).length, 1, "retirada ainda sem cotação não promete nada");
  }
});

test("Pix e cartão avisam a retirada, e só ela: juntar e envio passam falso", () => {
  for (const forma of ["pix", "card"]) {
    assert.ok(tela.includes(`moneyLines(${forma}Cents, chosen ? shippingFor("${forma}") : undefined, mode === "pickup")`), forma);
  }
  assert.equal(tela.split("...moneyLines(").length - 1, 2);
});

test("Revisão, resumo e lista da barra: \"Retirada em Goiânia-GO\"; envio e juntar iguais", () => {
  assert.equal(shippingLabel("pickup", { ...PAC, serviceID: -1 }, ""), "Retirada em Goiânia-GO");
  assert.equal(shippingLabel("ship", PAC, ""), "Frete · Correios PAC");
  assert.equal(shippingLabel("ship", null, ""), "Frete");
  assert.equal(shippingLabel("join", null, "118"), "Junto com o pedido #118");
  assert.equal(shippingLabel("join", null, ""), "Junto com outro pedido");
});

test("o nome da retirada no GA4 não usa a frase da tela", () => {
  assert.equal(PICKUP_TIER, "Retirada em mãos");
  assert.match(tela, /trackAddShippingInfo\(lines, totalCents, mode === "pickup" \? PICKUP_TIER : shippingLabel\(mode, chosen, joinOrder\)\)/);
});
