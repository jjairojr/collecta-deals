import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 196 (G645, Proposta 1 do Designer): a 360 a faixa do frete cabe em 1 linha na carta
// avulsa e no slab. Só tamanho, só abaixo de 380 px: texto, acessório e caixa não mudam.
const ler = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const faixa = ler("components/product/FreeShippingLine.tsx");
const classes = (tom) => {
  const m = faixa.match(/escuro\n\s+\? "([^"]+)"\n\s+: "([^"]+)"/);
  assert.ok(m, "as duas classes da faixa");
  return (tom === "escuro" ? m[1] : m[2]).split(" ");
};

test("G645: abaixo de 380 px a faixa escura fica com 12 px de letra e 8 px de lado", () => {
  const c = classes("escuro");
  for (const k of ["px-3", "text-[15px]", "max-[379px]:px-2", "max-[379px]:text-[12px]"]) {
    assert.ok(c.includes(k), k);
  }
  assert.ok(!c.includes("max-[379px]:text-[13px]"), "uma regra de letra só");
});

test("G645: a faixa rosa (caixa e acessório) segue como no #273", () => {
  const c = classes("rosa");
  assert.ok(c.includes("max-[379px]:text-[13px]"));
  assert.deepEqual(c.filter((k) => k.startsWith("max-[379px]:")), ["max-[379px]:text-[13px]"]);
});

test("G645: a caixa do preço da carta perde só os lados, e só abaixo de 380 px", () => {
  const carta = ler("components/product/SingleDetailView.tsx");
  assert.match(carta, /className="sticker mt-6 rounded-\[14px\] bg-surface p-6 max-\[379px\]:px-4 max-lg:flex max-lg:flex-col"/);
  assert.equal(carta.split("max-[379px]:").length, 2);
  assert.doesNotMatch(ler("components/product/SealedDetailView.tsx"), /max-\[379px\]:px-4/);
});

test("196: com a caixa mais estreita, o valor da parcela não se parte entre linhas", () => {
  const view = ler("components/product/SingleDetailView.tsx");
  assert.match(view, /em \$\{plan\.count\}x de \$\{brlTogether\(plan\.each\)\} sem juros/);
});
