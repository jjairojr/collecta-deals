import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { cardPlan, installmentPlan, MAX_INSTALLMENTS } = await import("../lib/payment.ts");
const ler = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");

// G449: selado e acessório diziam "em até 6x" até no toploader de R$ 5,50 (6x de R$ 0,92).
// Agora seguem a carta avulsa: parcela mínima de R$ 5, e o valor da parcela aparece.
test("parcelas do selado e do acessório: mínimo de R$ 5 por parcela, até 6x", () => {
  assert.deepEqual(cardPlan(6149, true), { count: 6, each: 1025 }, "booster 30 anos: 6x de R$ 10,25");
  assert.deepEqual(cardPlan(1650, true), { count: 3, each: 550 }, "shield básico: 3x de R$ 5,50");
  assert.deepEqual(cardPlan(2200, true), { count: 4, each: 550 }, "shield Meeple: 4x de R$ 5,50");
  assert.deepEqual(cardPlan(1000, true), { count: 2, each: 500 });
  assert.equal(cardPlan(999, true), null, "abaixo de R$ 10 não divide");
  assert.equal(cardPlan(550, true), null, "toploader: o texto de hoje");
  assert.deepEqual(cardPlan(484000, true), { count: MAX_INSTALLMENTS, each: 80667 }, "nunca passa de 6x");
  // A mesma conta da carta avulsa.
  for (const centavos of [500, 999, 1000, 1650, 2999, 6149, 32000]) {
    assert.deepEqual(cardPlan(centavos, true), installmentPlan(centavos));
  }
  // Sem a conta no "sem juros", nada de valor de parcela: a página fica como hoje.
  assert.equal(cardPlan(6149, false), null);
});

test("página e grade do selado usam a regra; sem ela, o 'em até 6x' de hoje", () => {
  const pagina = ler("components/product/SealedDetailView.tsx");
  assert.match(pagina, /const plan = cardPrice !== undefined \? cardPlan\(cardPrice\) : null;/);
  assert.match(
    pagina,
    /ou <strong className="text-white">\{brl\(cardPrice\)\}<\/strong>\s*\{plan\s*\? ` em \$\{plan\.count\}x de \$\{brl\(plan\.each\)\} sem juros`\s*: ` em até \$\{installments\}x\$\{SEM_JUROS\} no cartão`\}/,
  );
  const grade = ler("components/SealedCard.tsx");
  assert.match(grade, /const plan = item\.cardPrice !== undefined \? cardPlan\(item\.cardPrice\) : null;/);
  assert.match(
    grade,
    /ou \{brl\(item\.cardPrice\)\}\s*\{plan\s*\? ` em \$\{plan\.count\}x de \$\{brl\(plan\.each\)\} sem juros`\s*: ` em até \$\{CARD_PRICED_INSTALLMENTS\}x\$\{SEM_JUROS\} no cartão`\}/,
  );
  // A 360 px, "no cartão, em" quebrava a linha e tirava o ADICIONAR da primeira tela.
  // O "6x" já diz que é cartão; abaixo de R$ 10 fica o "no cartão" de hoje.
  assert.doesNotMatch(pagina, /no cartão, em/);
  assert.doesNotMatch(grade, /no cartão, em/);
  // O checkout continua mandando até 6x ao Mercado Pago: G449 é só texto.
  assert.equal(MAX_INSTALLMENTS, 6);
});
