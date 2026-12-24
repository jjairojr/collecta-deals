import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 109: em Goiânia a opção grátis é a Jadlog. O site não diz que o envio é só pelos Correios;
// o PAC e o SEDEX continuam com o nome dos Correios, porque são deles.
const ARQUIVOS = [
  "app/carta/[slug]/page.tsx",
  "components/product/SingleDetailView.tsx",
  "components/singles/CategoryExtras.tsx",
  "components/cart/CartView.tsx",
  "lib/llms.ts",
  "lib/trust.ts",
  "lib/sealed-faq.ts",
  "lib/guides.ts",
];

test("nenhum texto diz que o envio é só pelos Correios", () => {
  for (const f of ARQUIVOS) {
    const s = readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
    // Lote 272: "pelos Correios ou transportadora" fala dos dois, e vale.
    assert.doesNotMatch(s, /pelos\s+Correios(?!\s+ou\s+transportadora)|Entrega: Correios/, f);
  }
});

test("a página de frete não promete transportadora pelo nome", () => {
  const s = readFileSync(new URL("../app/frete/page.tsx", import.meta.url), "utf8");
  assert.match(s, /a opção de envio mais barata para o seu CEP\s+sai de graça/);
  assert.doesNotMatch(s, /PAC|Mini Envios|Jadlog/);
});
