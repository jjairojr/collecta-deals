/**
 * G1440 (CEO, aprovado pelo Jairo 28/12): o código do anúncio, para quem tem conta ou não.
 * O carrinho mostra uma linha curta e a etapa 3 do checkout já traz o código no campo,
 * sem aplicar. Valor, validade e regra do cupom são do servidor; aqui só o texto e a data
 * em que a linha some.
 */
export const AD_PROMO_CODE = "ANONOVO10";

/** Texto da Designer (design.md, "G1440 · textos do cupom sem login"): o que vem depois do código. */
export const AD_PROMO_TEXT = "10% de desconto até 04/01. Use na etapa de pagamento.";

/** A linha inteira, como a pessoa lê no carrinho. */
export const AD_PROMO_LINE = `Cupom ${AD_PROMO_CODE}: ${AD_PROMO_TEXT}`;

/** O cupom vale até 04/01/2027 23:59, hora de São Paulo (sem horário de verão: -03:00). */
export const AD_PROMO_ENDS_AT = Date.parse("2027-01-05T00:00:00-03:00");

/** Se a linha e o código preenchido ainda valem nesta hora. */
export function adPromoOn(now: number = Date.now()): boolean {
  return now < AD_PROMO_ENDS_AT;
}
