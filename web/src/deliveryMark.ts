// Lote 178: marcar a compra inteira como entregue. O servidor marca todo lote
// da compra que tem quantidade e ainda está sem a marca. A conta da tela segue
// a mesma regra, para a confirmação dizer o número certo.

import type { DeliveredCount } from "./api";

export interface DeliveryRow {
  delivered?: boolean;
  qty: number;
}

export function toDeliver(items: DeliveryRow[]): { lots: number; units: number } {
  let lots = 0;
  let units = 0;
  for (const it of items) {
    if (!it.delivered && it.qty > 0) {
      lots++;
      units += it.qty;
    }
  }
  return { lots, units };
}

// Texto provisório: o final vem do Designer.
export const DELIVER_ALL_LABEL = "Marcar compra inteira como entregue";

export function deliverAllConfirm(lots: number, units: number): string {
  const what = lots === 1 ? "1 item" : `${lots} itens`;
  const un = units === 1 ? "1 un." : `${units} un.`;
  return `Marcar ${what} desta compra como entregue (${un})? A data de entrega fica a de hoje. Não dá para desfazer pela tela.`;
}

// Texto provisório da nota depois de marcar: o final vem do Designer.
export function deliverAllDone(r: DeliveredCount): string {
  const parts = [r.marked === 1 ? "1 marcado" : `${r.marked} marcados`];
  if (r.already > 0) {
    parts.push(r.already === 1 ? "1 já estava entregue" : `${r.already} já estavam entregues`);
  }
  if (r.skipped > 0) {
    parts.push(r.skipped === 1 ? "1 sem unidade ficou de fora" : `${r.skipped} sem unidade ficaram de fora`);
  }
  return `${parts.join(", ")}.`;
}
