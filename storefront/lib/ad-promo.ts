/**
 * G1440 (CEO, aprovado pelo Jairo 28/12): o código do anúncio, para quem tem conta ou não.
 * O carrinho mostra uma linha curta e a etapa 3 do checkout já traz o código no campo,
 * sem aplicar. Valor, validade e regra do cupom são do servidor; aqui só o texto e a data
 * em que a linha some.
 */
export const AD_PROMO_CODE = "ANONOVO10";

/** Texto do CEO (lote G1440), até a Designer mandar o dela. */
export const AD_PROMO_LINE = "Cupom ANONOVO10: 10% off. Aplique no pagamento.";

/** O cupom vale até 04/01/2027 23:59, hora de São Paulo (sem horário de verão: -03:00). */
export const AD_PROMO_ENDS_AT = Date.parse("2027-01-05T00:00:00-03:00");

/** Se a linha e o código preenchido ainda valem nesta hora. */
export function adPromoOn(now: number = Date.now()): boolean {
  return now < AD_PROMO_ENDS_AT;
}
