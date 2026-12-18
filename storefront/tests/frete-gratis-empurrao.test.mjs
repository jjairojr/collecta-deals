import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import "./hooks.mjs";

// Lote 256 (pedido do Jairo, 18/12): a barra do frete grátis no aviso de adicionado, a faixa
// "Complete com" no carrinho, a barra no resumo do checkout e os 3 eventos. O mínimo vem
// sempre do servidor (freeShippingMinBRL); aqui ele vale 300 só como no laboratório.
const nudge = await import("../lib/free-shipping-nudge.ts");
const ler = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const MIN = 300;

test("1: a barra faz a conta do carrinho, no Pix, com >= como o servidor", () => {
  assert.deepEqual(nudge.nudgeBar(MIN, 12000, false), { kind: "missing", amount: "R$ 180,00", missingCents: 18000, pct: 40 });
  const quase = nudge.nudgeBar(MIN, 29999, false);
  assert.equal(quase.kind, "missing");
  assert.equal(quase.amount, "R$ 0,01");
  assert.equal(quase.missingCents, 1);
  assert.deepEqual(nudge.nudgeBar(MIN, 30000, false), { kind: "free" });
  assert.deepEqual(nudge.nudgeBar(MIN, 45000, false), { kind: "free" });
  // Sem mínimo no servidor: sem barra. Com o aviso do envelope no carrinho: a barra também some.
  assert.equal(nudge.nudgeBar(0, 12000, false), null);
  assert.equal(nudge.nudgeBar(0, 45000, false), null);
  assert.equal(nudge.nudgeBar(MIN, 5000, true), null);
  // Outro mínimo do servidor, outra conta: nada fixo.
  assert.equal(nudge.nudgeBar(250, 12000, false).amount, "R$ 130,00");
});

test("1: o aviso de adicionado mostra a barra com o mínimo do servidor", () => {
  const toast = ler("components/cart/CartToast.tsx");
  assert.match(toast, /freeShippingMinBRL = 0/);
  assert.match(toast, /nudgeBar\(\s*freeShippingMinBRL,\s*total,/);
  assert.match(toast, /<FreeShippingNudgeBar bar=\{bar\}/);
  assert.match(ler("app/layout.tsx"), /<CartToast accessory=\{pickCardAccessory\(accessories\)\} freeShippingMinBRL=\{catalog\.freeShippingMinBRL\} \/>/);
  const barra = ler("components/cart/FreeShippingNudge.tsx");
  assert.match(barra, /Frete grátis liberado \{FREE_OPTION\}/);
  assert.match(barra, /para o frete grátis\./);
});

test("nenhum valor fixo de mínimo nem transportadora no código novo", () => {
  for (const f of ["lib/free-shipping-nudge.ts", "components/cart/FreeShippingNudge.tsx", "components/cart/CompleteWith.tsx"]) {
    let src;
    try {
      src = ler(f);
    } catch {
      continue;
    }
    assert.doesNotMatch(src, /300/, f);
    assert.doesNotMatch(src, /\b(Correios|SEDEX|PAC)\b/, f);
    assert.doesNotMatch(src, /booster/i, f);
    assert.doesNotMatch(src, /freeAboveBRL/, f);
  }
});
