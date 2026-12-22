import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G869 (lote 286): quem vem do anúncio só descobria no CEP que o correio não chega antes do
// Natal. Até 24/12, a caixa Entrega da página do produto abre com "pelo correio, não chega
// antes do Natal." De 25/12 em diante, volta o texto de antes, pela mesma beforeChristmas().
const { beforeChristmas, CHRISTMAS_MAIL_NOTE, CHRISTMAS_NOTE } = await import("../lib/christmas.ts");

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

test("o aviso do correio vale até 24/12 e some de 25/12 em diante", () => {
  assert.equal(CHRISTMAS_MAIL_NOTE, "pelo correio, não chega antes do Natal.");
  for (const d of ["2026-12-20", "2026-12-21", "2026-12-24"]) assert.equal(beforeChristmas(d), true, d);
  for (const d of ["2026-12-25", "2026-12-26", "2027-01-02"]) assert.equal(beforeChristmas(d), false, d);
  // O aviso do checkout não muda.
  assert.equal(CHRISTMAS_NOTE, "Não chega antes do Natal. Retire na loja em Goiânia até 24/12 às 20h.");
});

test("a caixa Entrega abre com o aviso só enquanto beforeChristmas, e mantém o resto", () => {
  const note = read("components/product/FreeShippingNote.tsx");
  assert.match(note, /^"use client";/);
  assert.match(note, /const mail = useBeforeChristmas\(christmasMail\);/);
  assert.match(note, /<strong>Entrega:<\/strong>\{" "\}\n\s*\{mail \? `\$\{CHRISTMAS_MAIL_NOTE\} \$\{handling\.charAt\(0\)\.toUpperCase\(\)\}\$\{handling\.slice\(1\)\}` : handling\} prazo/);
  // O resto fica: postagem, prazo no checkout, retirada em Goiânia e o aviso da retirada no Natal.
  assert.match(note, /const handling = preorder \? "o" : `postamos em até \$\{HANDLING_LABEL\}\. O`;/);
  assert.match(note, /Em Goiânia, retire na loja sem frete\.\n\s*<ChristmasPickupNote initial=\{christmasPickup\} \/>/);
});

test("o navegador refaz a conta: página ISR de 24/12 perde o aviso em 25/12", () => {
  const src = read("components/chrome/ChristmasClosedNote.tsx");
  const hook = src.slice(src.indexOf("export function useBeforeChristmas"), src.indexOf("export default function ChristmasClosedNote"));
  assert.match(hook, /return useNow\(initial, \(\) => beforeChristmas\(\)\);/);
  const useNow = src.slice(src.indexOf("function useNow"), src.indexOf("export function useChristmasClosedNote"));
  assert.match(useNow, /useState\(initial\)/);
  assert.match(useNow, /useEffect\(\(\) => \{\s*setValue\(now\(\)\);/);
});

test("as páginas de produto passam a conta do servidor até a caixa", () => {
  for (const page of ["app/selado/[slug]/page.tsx", "app/acessorio/[slug]/page.tsx", "app/carta/[slug]/page.tsx"]) {
    assert.match(read(page), /christmasMail=\{beforeChristmas\(\)\}/, page);
  }
  assert.match(read("components/product/SealedDetailView.tsx"), /christmasMail=\{christmasMail\}/);
  assert.match(read("components/product/SingleDetailView.tsx"), /christmasMail=\{christmasMail\}/);
  // Não toca no checkout.
  assert.doesNotMatch(read("components/checkout/CheckoutView.tsx"), /CHRISTMAS_MAIL_NOTE|useBeforeChristmas/);
});
