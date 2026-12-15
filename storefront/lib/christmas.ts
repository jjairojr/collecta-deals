import { storeToday } from "@/lib/preorder";
import { SHIPPING } from "@/lib/store";

/** A véspera. Entrega prevista para ela já traz o aviso; de 25/12 em diante não há aviso. */
const CHRISTMAS_EVE = "2026-12-24";

export const CHRISTMAS_NOTE = "Pode não chegar antes do Natal.";

/** A data (AAAA-MM-DD) `days` dias úteis depois de `date`, de segunda a sexta. Feriado não entra na conta. */
export function addBusinessDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  for (let left = days; left > 0; ) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) {
      left--;
    }
  }
  return d.toISOString().slice(0, 10);
}

/**
 * Se a entrega, no prazo máximo da cotação, cai em 24/12 ou depois. O prazo dos Correios conta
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
  return addBusinessDays(posted, deliveryDays) >= CHRISTMAS_EVE;
}
