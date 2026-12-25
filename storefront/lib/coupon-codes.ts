import "server-only";
import { referralMe } from "@/lib/collecta";

/**
 * G1114-B: prazo da busca da lista de cupons na rota do pedido. É o máximo que ela
 * soma a um pedido com cupom. Passou do prazo, o pedido segue sem códigos, como antes.
 */
export const COUPON_CODES_TIMEOUT_MS = 1500;

/**
 * Os códigos dos cupons pedidos, achados na lista da própria sessão (o mesmo filtro da
 * lista do checkout: liberado e não usado). Só entra o id que o pedido pede. Servem só
 * para o servidor soltar os cupons quando a resposta da reserva se perde.
 * Qualquer falha devolve {}: a busca nunca recusa nem segura o pedido.
 */
export async function couponCodesFor(
  token: string,
  couponIds: string[],
  timeoutMs: number = COUPON_CODES_TIMEOUT_MS,
): Promise<Record<string, string>> {
  if (couponIds.length === 0) return {};
  try {
    const overview = await referralMe(token, AbortSignal.timeout(timeoutMs));
    const codes: Record<string, string> = {};
    for (const c of overview.coupons ?? []) {
      if (
        couponIds.includes(c.id) &&
        c.unlockedAt !== null &&
        c.usedAt === null &&
        typeof c.code === "string" &&
        c.code !== ""
      ) {
        codes[c.id] = c.code;
      }
    }
    return codes;
  } catch {
    return {};
  }
}
