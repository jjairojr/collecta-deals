import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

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

// G1204: CEP geral da cidade recusado na cotação. A pessoa ganha a busca do CEP da rua nos
// Correios, e a frase cinza deixa de dizer "se o CEP estiver certo".
const { default: NoCarrierHelp, CORREIOS_CEP_URL } = await import("../components/checkout/NoCarrierHelp.tsx");
const { noCarrierNotice } = await import("../lib/checkout-address.ts");
const view = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8");

const html = (cep, hasPickup) => renderToStaticMarkup(createElement(NoCarrierHelp, { cep, hasPickup }));
const LINK = "Buscar o CEP da rua nos Correios";

test("G1204: CEP geral (69900000) mostra a busca dos Correios em outra aba", () => {
  const out = html("69900000", true);
  assert.equal(CORREIOS_CEP_URL, "https://buscacepinter.correios.com.br/app/endereco/index.php");
  const a = out.match(/<a [^>]*>[\s\S]*?<\/a>/)?.[0] ?? "";
  assert.ok(a.includes(LINK), "o link aparece");
  assert.ok(a.includes(`href="${CORREIOS_CEP_URL}"`));
  assert.ok(a.includes('target="_blank"'));
  assert.ok(a.includes('rel="noopener noreferrer"'));
  assert.ok(a.includes('<span class="sr-only"> (abre em outra aba)</span>'), "o leitor de tela sabe da aba nova");
  assert.ok(a.includes("min-h-[48px]") && a.includes("text-brand-soft"), "o mesmo estilo do Falar no WhatsApp");
  assert.equal(out.match(/<a /g).length, 1, "um link só");
});

test("G1204: CEP com erro (69900099) não mostra o link e a frase fica como antes", () => {
  for (const cep of ["69900099", "00000123"]) {
    assert.ok(!html(cep, true).includes(LINK), cep);
    assert.ok(!html(cep, true).includes("<a "), cep);
  }
  assert.equal(html("69900099", true), '<p class="mt-2 text-muted">Se o CEP estiver certo, retire na loja em Goiânia ou fale com a gente.</p>');
  assert.equal(html("69900099", false), '<p class="mt-2 text-muted">Se o CEP estiver certo, fale com a gente.</p>');
});

test("G1204: no CEP geral, a frase cinza muda e segue a retirada", () => {
  assert.ok(html("69900000", true).endsWith('<p class="mt-2 text-muted">Ou retire na loja em Goiânia, ou fale com a gente.</p>'));
  assert.ok(html("69900000", false).endsWith('<p class="mt-2 text-muted">Ou fale com a gente.</p>'));
  assert.ok(!html("69900000", true).includes("Se o CEP estiver certo"));
  assert.ok(!html("69900000", false).includes("Goiânia"));
});

test("G1204: o checkout usa o bloco no lugar da frase antiga, e o resto não muda", () => {
  const start = view.indexOf("Não achamos frete para o CEP <strong");
  const end = view.indexOf("Falar no WhatsApp", start);
  assert.ok(start > 0 && end > start);
  const block = view.slice(start, end);
  assert.match(block, /<NoCarrierHelp cep=\{cepDigits\} hasPickup=\{Boolean\(pickupOption\)\} \/>/);
  assert.ok(!block.includes("Se o CEP estiver certo"), "a frase antiga saiu da tela");
  assert.match(block, /origin="checkout_sem_frete"/);
  assert.equal(view.match(/<NoCarrierHelp /g).length, 1);
  // O aviso do CONTINUAR não muda (checkout-address.ts:34).
  assert.equal(noCarrierNotice("69900000"), "Não achamos frete para esse CEP. Use o CEP da sua rua.");
  assert.equal(noCarrierNotice("69900099"), "Não achamos frete para esse CEP. Confira os 8 números e digite de novo.");
});
