import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import "./hooks.mjs";

// G537 (lote 167): o "cerca de R$ 25" era número fixo e errado (a cotação de 13/12 deu R$ 13,76
// para Goiânia e R$ 35,12 para Manaus). Fica só "calculado pelo CEP no checkout" (regra 10:
// frete sai do sistema, nunca de texto fixo).
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const FONTES = ["app/frete/page.tsx", "app/llms-full.txt/route.ts", "lib/llms.ts", "components/ui/ShippingFacts.tsx", "lib/store.ts"];

test("nenhum valor fixo de frete no /frete, no llms, no llms-full nem na linha das páginas de entrada", () => {
  for (const f of FONTES) {
    const src = le(f);
    assert.doesNotMatch(src, /cerca de|a partir de uns|SHIPPING\.minBRL|minBRL: 25/, f);
  }
});

test("todos dizem que o frete é calculado pelo CEP no checkout", () => {
  for (const f of FONTES.slice(0, 4)) {
    assert.match(le(f), /calculad[oa] pelo CEP no checkout/, f);
  }
});

test("llms.txt: sem os dois-pontos antes de \"na opção mais barata\"", async () => {
  const { llmsLines } = await import("../lib/llms.ts");
  assert.doesNotMatch(le("lib/llms.ts"), /no Pix: \$\{FREE_OPTION\}/);
  assert.equal(typeof llmsLines, "function");
});
