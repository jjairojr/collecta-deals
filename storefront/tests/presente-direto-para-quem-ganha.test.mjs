import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { guideBySlug } = await import("../lib/guides.ts");

// Lote 208, G675: o guia cita o campo pelo nome dele no checkout.
test('o guia conta do campo "Quem vai receber?", que existe na Entrega', () => {
  const embrulhar = guideBySlug("presente-pokemon-ate-100").sections.find((s) => s.title === "Antes de embrulhar");
  const frase = embrulhar.body.find((p) => p.includes("direto para quem ganha"));
  assert.equal(frase, 'Vai mandar direto para quem ganha? No checkout, na Entrega, preencha "Quem vai receber?".');
  const campo = frase.match(/"(.+)"/)[1];
  const checkout = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8");
  assert.ok(checkout.includes(`label="${campo}"`));
  // Nota, preço e embrulho no pacote não foram conferidos: o guia não fala deles.
  assert.doesNotMatch(frase, /nota|preço|embrulh/i);
});
