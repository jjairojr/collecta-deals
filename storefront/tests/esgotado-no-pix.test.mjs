import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ler = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");

// G448: com Pix e cartão em preços diferentes, o esgotado diz que o último preço é o do Pix.
test("esgotado: 'último preço na loja, no Pix', com o preço no Pix", () => {
  const caixa = ler("components/product/SoldOutBox.tsx");
  assert.match(caixa, />último preço na loja, no Pix</);
  assert.doesNotMatch(caixa, />último preço na loja</);
  for (const pagina of ["components/product/SealedDetailView.tsx", "components/product/SingleDetailView.tsx"]) {
    const uso = ler(pagina).match(/<SoldOutBox[\s\S]*?\/>/);
    assert.ok(uso, pagina);
    assert.match(uso[0], /price=\{item\.price( \* units)?\}/, `${pagina}: o preço da caixa é o do Pix`);
  }
});
