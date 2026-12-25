import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1086: o 409 previous_order_active da #412 tem frase própria, com link para Meus pedidos.
// O número vem de previousOrder (internal/api/orders.go, replaceFailed). Respostas inventadas.

registerHooks({
  resolve(spec, ctx, next) {
    if (/^next\/[a-z-]+$/.test(spec) && spec !== "next/server") {
      return next(`${spec}.js`, ctx);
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

const { createElement, Fragment } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { orderErrorText } = await import("../lib/checkout.ts");
const { orderErrorNotice } = await import("../components/checkout/OrderErrorNotice.tsx");
const tela = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8");
const GENERICO = "Não foi possível criar o pedido. Tente de novo em instantes.";
const html = (node) => renderToStaticMarkup(createElement(Fragment, null, node)).replace(/<!-- -->/g, "");
const LINK = '<a class="underline underline-offset-2 focus-visible:outline-outline!" href="/conta/pedidos">Meus pedidos</a>';

test("G1086.1: com o número, a frase diz o pedido e leva a Meus pedidos", () => {
  // Corpo da #412: {"error":"previous_order_active","previousOrder":1234}
  const corpo = { error: "previous_order_active", previousOrder: 1234 };
  assert.equal(orderErrorText(corpo.error, corpo.previousOrder), "Seu pedido #1234 anterior acabou de ser pago. Veja em Meus pedidos.");
  assert.equal(html(orderErrorNotice(corpo.error, corpo.previousOrder)), `Seu pedido #1234 anterior acabou de ser pago. Veja em ${LINK}.`);
  // O checkout passa o número da resposta.
  assert.match(tela, /\} else \{\s*setNotice\(orderErrorNotice\(data\.error, data\.previousOrder\)\);\s*\}\s*\} catch \{/);
});

test("G1086.2: sem número válido, a frase sai sem ele, com o mesmo link", () => {
  const sem = "Seu pedido anterior acabou de ser pago. Veja em Meus pedidos.";
  for (const n of [undefined, null, 0, -3, 12.5, "1234", Number.NaN]) {
    assert.equal(orderErrorText("previous_order_active", n), sem, String(n));
    assert.equal(html(orderErrorNotice("previous_order_active", n)), `Seu pedido anterior acabou de ser pago. Veja em ${LINK}.`, String(n));
  }
  // Sem urgência e sem promessa.
  assert.doesNotMatch(sem, /já|corra|agora|logo|avis|vamos|garant|reembols|estorn/i);
});

test("G1086.3: outro 409 continua no texto genérico, sem link", () => {
  for (const code of ["conflict", "pedido_em_andamento", undefined]) {
    assert.equal(orderErrorText(code, 1234), GENERICO, String(code));
    assert.equal(orderErrorNotice(code, 1234), GENERICO, String(code));
  }
  // Os códigos que já tinham texto seguem iguais, e o número não entra neles.
  assert.equal(orderErrorText("erro_interno", 1234), "Não conseguimos criar o pedido. Nada foi cobrado. Tente de novo ou feche pelo WhatsApp.");
  assert.equal(orderErrorNotice("cpf inválido", 1234), "Confira o CPF em Seus dados.");
});
