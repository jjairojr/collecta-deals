import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const selado = readFileSync(new URL("../components/product/SealedDetailView.tsx", import.meta.url), "utf8");

// G447: no celular o selo "Promoção de Natal até 24/12" descia para depois dos botões
// (max-lg:order-1), e na primeira tela ficava só "de R$ 74,90 por". Agora os dois dividem
// uma linha acima do preço; no computador, o bloco de sempre.
test("selo da promoção e 'de ... por' na mesma linha no celular, acima do preço", () => {
  const inicio = selado.indexOf("{wasPrice !== undefined && (promoLabel || !kit) && (");
  assert.ok(inicio > 0, "um bloco só para o selo e o preço de antes");
  const bloco = selado.slice(inicio, selado.indexOf("{brl(price)}", inicio));
  assert.match(
    bloco,
    /^[^\n]*\n\s*<div className="max-lg:mb-1 max-lg:flex max-lg:flex-wrap max-lg:items-center max-lg:gap-x-3 max-lg:gap-y-1\.5">/,
  );
  assert.ok(bloco.indexOf("{promoLabel}") < bloco.indexOf("line-through"), "selo antes do preço de antes");
  assert.doesNotMatch(bloco, /max-lg:order-1|max-lg:mt-5|max-lg:self-start/, "o selo não desce mais para o fim");
  // Computador: as mesmas classes de antes (selo em bloco acima, "de ... por" com mb-1).
  assert.match(bloco, /className="mb-3 inline-block bg-brand px-2\.5 py-1\.5 font-display text-sm font-bold text-white max-lg:mb-0 max-lg:py-1"/);
  assert.match(bloco, /className="mb-1 text-sm text-muted max-lg:mb-0"/);
  // Com kit escolhido some o "de ... por", mas o selo fica.
  assert.match(bloco, /\{promoLabel && \(/);
  assert.match(bloco, /\{!kit && \(/);
  assert.equal(selado.match(/\{promoLabel\}/g).length, 1, "um selo só na página");
});
