import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const {
  NOVIDADES_REFUSAL,
  promoChangedNote,
  promoCheckLines,
  promoDiscountCents,
  promoFrom,
  promoItemsCents,
  promoLabel,
  promoLineNote,
  promoSkusIn,
  promoUnitsNote,
} = await import("../lib/coupons.ts");

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const nbsp = (s) => s.replace(/ /g, " ");

// Carrinho misto: 2 unidades de novidade (1 linha) e 4 de produtos antigos (2 linhas).
const nova = { sku: "nova-1", qty: 2, price: 5000, cardPrice: 5500 };
const velha = { sku: "velha-1", qty: 3, price: 2000, cardPrice: 2200 };
const kit = { sku: "booster#x6", qty: 1, price: 33540, cardPrice: 36894 };
const misto = [nova, velha, { ...velha, sku: "velha-2", qty: 1 }];

// O que o servidor responde em /api/promos/check (contrato do Dash, 13/12 ~21h50).
const comunidade = (eligibleSkus) =>
  promoFrom({ code: "COMUNIDADE5", kind: "percent", percentBps: 500, valueCents: 0, minItemsCents: 0, novidadesHoras: 48, eligibleSkus });
const bemvindo = promoFrom({ code: "BEMVINDO", kind: "percent", percentBps: 1000, valueCents: 0, minItemsCents: 0, novidadesHoras: 0, eligibleSkus: [] });

test("G577: o desconto sai só das linhas de novidade, no preço de cada pagamento, uma vez sobre a soma", () => {
  const p = comunidade(["nova-1"]);
  assert.equal(promoItemsCents(misto, p, "pix"), 10000);
  assert.equal(promoItemsCents(misto, p, "card"), 11000);
  assert.equal(promoDiscountCents(promoItemsCents(misto, p, "pix"), p), 500);
  assert.equal(promoDiscountCents(promoItemsCents(misto, p, "card"), p), 550);
  // floor uma vez sobre a soma, não linha a linha: 3 × 3333 = 9999, 5% = 499 (linha a linha daria 498).
  const tres = [{ sku: "a", qty: 1, price: 3333 }, { sku: "b", qty: 1, price: 3333 }, { sku: "c", qty: 1, price: 3333 }];
  const p3 = comunidade(["a", "b", "c"]);
  assert.equal(promoDiscountCents(promoItemsCents(tres, p3, "pix"), p3), 499);
  // Valor fixo: nunca passa da soma das novidades.
  const fixo = promoFrom({ code: "X", kind: "fixed", percentBps: 0, valueCents: 20000, novidadesHoras: 48, eligibleSkus: ["nova-1"] });
  assert.equal(promoDiscountCents(promoItemsCents(misto, fixo, "pix"), fixo), 10000);
  // Kit conta quando o servidor diz que a base é novidade (o SKU do kit vem em eligibleSkus).
  assert.equal(promoItemsCents([kit, velha], comunidade(["booster#x6"]), "pix"), 33540);
});

test("G577: BEMVINDO e cupom antigo (sem os campos novos) continuam na loja toda", () => {
  assert.equal(promoItemsCents(misto, bemvindo, "pix"), 10000 + 6000 + 2000);
  const antigo = promoFrom({ code: "BEMVINDO", kind: "percent", percentBps: 1000, valueCents: 0 });
  assert.equal(antigo.novidadesHoras, 0);
  assert.deepEqual(antigo.eligibleSkus, []);
  assert.equal(promoItemsCents(misto, antigo, "card"), 11000 + 6600 + 2200);
  assert.equal(nbsp(promoLabel(antigo)), "10% nos itens");
  assert.deepEqual(promoSkusIn(misto, antigo), ["nova-1", "velha-1", "velha-2"]);
  assert.equal(promoLineNote(antigo, "nova-1"), null);
  assert.equal(promoUnitsNote(misto, antigo), null);
  // Lixo no campo novo não liga o filtro.
  assert.equal(promoFrom({ code: "Y", kind: "percent", percentBps: 500, novidadesHoras: "48", eligibleSkus: null }).novidadesHoras, 0);
});

test("G577: textos do Designer (T1, T2, T3, T4)", () => {
  const p = comunidade(["nova-1"]);
  assert.equal(promoLabel(p), "5% nas novidades");
  const fixo = promoFrom({ code: "X", kind: "fixed", percentBps: 0, valueCents: 1000, novidadesHoras: 48, eligibleSkus: [] });
  assert.equal(nbsp(promoLabel(fixo)), "R$ 10,00 nas novidades");
  assert.equal(promoLineNote(p, "nova-1"), "novidade, com 5% do cupom");
  assert.equal(promoLineNote(p, "velha-1"), null);
  // Conta unidades (2 de 6), não linhas.
  assert.equal(promoUnitsNote(misto, p), "Desconto em 2 dos 6 itens: só nas novidades.");
  assert.equal(promoUnitsNote([{ ...nova, qty: 1 }, velha], p), "Desconto em 1 dos 4 itens: só nas novidades.");
  // Tudo novidade: a frase some.
  assert.equal(promoUnitsNote([nova], p), null);
  assert.equal(NOVIDADES_REFUSAL, "Esse cupom vale só para as novidades, e o carrinho não tem nenhuma");
  const duas = [nova, { sku: "nova-2", qty: 1, price: 100 }, velha];
  assert.equal(
    promoChangedNote(duas, ["nova-1", "nova-2"], ["nova-1"]),
    "O desconto de novidade acabou para 1 item. O total foi atualizado.",
  );
  assert.equal(
    promoChangedNote(duas, ["nova-1", "nova-2"], ["nova-2"]),
    "O desconto de novidade acabou para 2 itens. O total foi atualizado.",
  );
});

test("G577: o /api/cupom manda as linhas (SKU e quantidade) e o pedido manda promoSkus", () => {
  assert.deepEqual(promoCheckLines(misto), [
    { sku: "nova-1", qty: 2 },
    { sku: "velha-1", qty: 3 },
    { sku: "velha-2", qty: 1 },
  ]);
  assert.deepEqual(promoSkusIn(misto, comunidade(["nova-1", "fora-do-carrinho"])), ["nova-1"]);
  const cupom = src("app/api/cupom/route.ts");
  assert.match(cupom, /JSON\.stringify\(\{ code, collectaUserId: session\.user\.id, lines: checkLines\(payload\.lines\) \}\)/);
  const pedido = src("app/api/pedido/route.ts");
  assert.match(pedido, /promoSkus: rawPromoSkus, \.\.\.rest/);
  assert.match(pedido, /\.\.\.\(promoCode \? \{ promoSkus \} : \{\}\)/);
  // G1187: o checkPromo mudou para lib/coupons.ts, com o mesmo corpo. G1440: mais o CPF, sem conta.
  assert.match(src("lib/coupons.ts"), /body: JSON\.stringify\(\{ code, lines: promoCheckLines\(lines\), \.\.\.\(cpf \? \{ cpf \} : \{\}\) \}\)/);
  const view = src("components/checkout/CheckoutView.tsx");
  assert.match(view, /promoSkus: promo \? promoSkusIn\(lines, promo\) : \[\]/);
});

test("G577: o checkout usa só as linhas elegíveis no total, no Pix e no cartão", () => {
  const view = src("components/checkout/CheckoutView.tsx");
  assert.match(view, /const promoOff = \(m: PaymentMethod\) => \(promo \? promoDiscountCents\(promoItemsCents\(lines, promo, m\), promo\) : 0\);/);
  assert.match(view, /const promoCents = promoOff\(payment\);/);
  assert.equal(view.match(/const off = promo \? promoOff\(m\)/g)?.length, 2);
  // Nenhuma conta do cupom sobre o carrinho inteiro sobrou.
  assert.doesNotMatch(view, /promoDiscountCents\((itemsCents|items),/);
});

test("G577: promo_changed não cria pedido, atualiza as linhas e o total, e lista vazia tira o cupom com a recusa", () => {
  const view = src("components/checkout/CheckoutView.tsx");
  const branch = view.slice(view.indexOf('data.error === "promo_changed"'), view.indexOf('data.error === "coupon_invalid"'));
  assert.ok(branch.length > 0);
  assert.match(branch, /eligible\.length === 0/);
  assert.match(branch, /data\.message \?\? NOVIDADES_REFUSAL/);
  assert.match(branch, /setPromo\(null\)/);
  assert.match(branch, /setPromoInput\(promo\.code\)/);
  assert.match(branch, /promoChangedNote\(lines, promoSkusIn\(lines, promo\), eligible\)/);
  assert.match(branch, /setPromo\(\{ \.\.\.promo, eligibleSkus: eligible \}\)/);
  // Nada de abrir pagamento nem trocar de etapa nesse caminho.
  assert.doesNotMatch(branch, /location|setCardPay|setStep/);
});

test("G577: o carrinho mudou com o cupom de novidades: pergunta de novo ao servidor", () => {
  const view = src("components/checkout/CheckoutView.tsx");
  assert.match(view, /promo\.novidadesHoras <= 0 \|\| promoLinesKey === linesKey/);
  assert.match(view, /checkPromo\(code, lines, promoCPF\)/);
  // Marca da linha e frase embaixo do cupom vêm de lib/coupons.ts, sem texto solto.
  assert.match(view, /promoLineNote\(promo, l\.sku\)/);
  assert.match(view, /promoUnitsNote\(lines, promo\)/);
  assert.doesNotMatch(view, /só nas novidades|nas novidades"|novidade, com/);
});
