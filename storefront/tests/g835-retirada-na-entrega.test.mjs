import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G835: a retirada no Natal ficava só no fim da descrição (1.428 px). Agora ela se repete
// na caixa Entrega, logo depois de "Em Goiânia, retire na loja sem frete.".
const { CHRISTMAS_CLOSED_NOTE, CHRISTMAS_PICKUP_NOTE, showChristmasClosed } = await import("../lib/christmas.ts");

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

test("a frase da retirada é a mesma do aviso de Natal, e o aviso não muda", () => {
  assert.equal(CHRISTMAS_PICKUP_NOTE, "Retirada até 24/12 às 20h ou a partir de 26/12.");
  // O checkout e as outras páginas leem o aviso inteiro: o texto fica igual ao de antes.
  assert.equal(CHRISTMAS_CLOSED_NOTE, "Natal: loja fechada em 25/12. Retirada até 24/12 às 20h ou a partir de 26/12.");
  assert.ok(CHRISTMAS_CLOSED_NOTE.endsWith(CHRISTMAS_PICKUP_NOTE));
});

test("a caixa Entrega repete a retirada logo depois de Em Goiânia", () => {
  const note = read("components/product/FreeShippingNote.tsx");
  assert.match(note, /Em Goiânia, retire na loja sem frete: <StoreHoursInline \/>\.\n\s*<ChristmasPickupNote initial=\{christmasClosed\} \/>/);
});

test("some junto com o aviso da descrição: mesma conta, também no navegador", () => {
  const src = read("components/chrome/ChristmasClosedNote.tsx");
  const pickup = src.slice(src.indexOf("export function ChristmasPickupNote"));
  assert.match(pickup, /useChristmasClosed\(initial\)/);
  assert.match(pickup, /CHRISTMAS_PICKUP_NOTE/);
  assert.equal(showChristmasClosed("2026-12-24"), true);
  assert.equal(showChristmasClosed("2026-12-25"), true);
  assert.equal(showChristmasClosed("2026-12-26"), false);
});

test("as páginas de produto passam a conta do servidor, sem pular depois de montar", () => {
  for (const page of ["app/selado/[slug]/page.tsx", "app/acessorio/[slug]/page.tsx", "app/carta/[slug]/page.tsx"]) {
    assert.match(read(page), /christmasClosed=\{showChristmasClosed\(\)\}/, page);
  }
  assert.match(read("components/product/SealedDetailView.tsx"), /christmasClosed=\{christmasClosed\}/);
  assert.match(read("components/product/SingleDetailView.tsx"), /christmasClosed=\{christmasClosed\}/);
  // O checkout não muda.
  assert.doesNotMatch(read("components/checkout/CheckoutView.tsx"), /ChristmasPickupNote|CHRISTMAS_PICKUP_NOTE/);
});
