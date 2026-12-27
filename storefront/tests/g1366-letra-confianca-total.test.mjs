import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1366 (Designer, design.md "## G1366"): a 320 com letra 200%, "Empresa registrada: COLLECTA
// COLECIONAVEIS LTDA, CNPJ …" saía da caixa do bloco de confiança, e "R$ 341,80" saía da caixa
// do Pix aguardando, espremido ao lado do TOTAL. Só muda a quebra: texto, valor e letra iguais.
const le = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");

test("G1366.1 o Fact do bloco de confiança quebra a palavra larga dentro da coluna", () => {
  const fonte = le("components/cart/TrustBlock.tsx");
  const fact = fonte.slice(fonte.indexOf("function Fact("));
  assert.match(fact, /<span className="min-w-0 \[overflow-wrap:anywhere\]">\{children\}<\/span>/);
});

test("G1366.2 só a fileira do TOTAL quebra, e o valor desce sem nowrap", () => {
  const fonte = le("components/checkout/OrderStatusView.tsx");
  const inicio = fonte.indexOf('<dl className="mt-4 space-y-2 text-sm">');
  const resumo = fonte.slice(inicio, fonte.indexOf("</dl>", inicio));
  assert.ok(inicio > 0, "o resumo do pedido");
  const total = resumo.match(/<div className="([^"]+)">\s*<dt className="font-pixel text-\[10px\] text-white">TOTAL<\/dt>\s*<dd className="([^"]+)">/);
  assert.ok(total, "a fileira do TOTAL");
  assert.equal(total[1], "flex flex-wrap justify-between gap-x-3");
  assert.equal(total[2], "font-pixel text-[14px] text-brand", "valor com a mesma letra e sem nowrap");
  // As outras fileiras (frete, cupom) ficam como estão: só a do TOTAL foi medida.
  const fileiras = [...resumo.matchAll(/<div className="([^"]+)">/g)].map((m) => m[1]);
  assert.deepEqual(fileiras.filter((c) => c.includes("flex-wrap")), ["flex flex-wrap justify-between gap-x-3"]);
  assert.equal(fileiras.filter((c) => c === "flex justify-between text-[#c9c9d1]").length, 2);
});
