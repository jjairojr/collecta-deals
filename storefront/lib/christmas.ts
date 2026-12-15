import { storeToday } from "@/lib/preorder";
import { SHIPPING } from "@/lib/store";

/** Último dia em que um presente ainda chega a tempo. De 25/12 em diante não há aviso. */
const CHRISTMAS_EVE = "2026-12-24";

export const CHRISTMAS_NOTE = "Pode não chegar antes do Natal.";

/**
 * Feriados nacionais (MM-DD) que caem no fim do ano, quando a conta mais pesa. Lote 192:
 * sem eles, o PAC para Porto Alegre comprado em 14/12 leria "sex, 25/12". Os outros
 * feriados ficam de fora: a cotação já é um prazo máximo, e a data diz "Previsão".
 */
const HOLIDAYS = new Set(["12-25", "01-01"]);

/** A data (AAAA-MM-DD) `days` dias úteis depois de `date`: de segunda a sexta, sem 25/12 e 01/01. */
export function addBusinessDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  for (let left = days; left > 0; ) {
    d.setUTCDate(d.getUTCDate() + 1);
    const weekday = d.getUTCDay();
    if (weekday !== 0 && weekday !== 6 && !HOLIDAYS.has(d.toISOString().slice(5, 10))) {
      left--;
    }
  }
  return d.toISOString().slice(0, 10);
}

/**
 * Se a entrega, no prazo máximo da cotação, passa de 24/12. O prazo dos Correios conta
 * depois da postagem, então soma o dia útil que a loja tem para postar. Item de pré-venda
 * segura o pedido até a data dele; com a data vencida não há como contar, e o aviso entra.
 */
export function mayMissChristmas(
  deliveryDays: number,
  lines: { shipsFrom?: string }[] = [],
  today: string = storeToday(),
): boolean {
  if (today > CHRISTMAS_EVE || deliveryDays <= 0) {
    return false;
  }
  const preorder = lines.flatMap((l) => (l.shipsFrom ? [l.shipsFrom] : []));
  if (preorder.some((d) => d < today)) {
    return true;
  }
  const posted = [addBusinessDays(today, SHIPPING.handlingDays[1]), ...preorder].sort().at(-1) as string;
  return addBusinessDays(posted, deliveryDays) > CHRISTMAS_EVE;
}
