import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const pagina = readFileSync(new URL("../components/product/SealedDetailView.tsx", import.meta.url), "utf8");

// O iPhone de 390x844 mostra 699px da página com a barra do Safari à vista. Medidas em
// review do lote 38; aqui fica só o que as garante.
test("no celular, a foto tem a mesma altura com estoque, pré-venda ou esgotado", () => {
  const alturas = pagina.match(/h-\[clamp\([^\]]+\)\]/g);
  assert.deepEqual(alturas, ["h-[clamp(112px,15svh,200px)]"]);
});

test("a data da pré-venda é uma linha no celular e a caixa de sempre no computador", () => {
  const classe = /\{item\.shipsFrom && \(\s*<p className="([^"]+)"/.exec(pagina)[1].split(" ");
  const celular = classe.filter((c) => !c.startsWith("lg:"));
  assert.deepEqual(celular, ["mt-2", "text-sm", "text-white"]);
  for (const c of ["lg:mt-4", "lg:rounded-[8px]", "lg:border-[3px]", "lg:border-brand", "lg:bg-outline", "lg:px-3", "lg:py-2"]) {
    assert.ok(classe.includes(c), c);
  }
});

test("a data vem antes do botão de comprar", () => {
  assert.ok(pagina.indexOf("{item.shipsFrom && (") < pagina.indexOf("ref={barBuyNow ? undefined : pageButton}"));
  assert.match(pagina, /Pré-venda:<\/strong> envio e retirada a partir de/);
  assert.match(pagina, /Pré-venda<\/strong>, data de envio a confirmar\./);
});
