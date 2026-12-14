// Lote 178: marcar a compra inteira como entregue. O servidor marca todo lote
// da compra que tem quantidade e ainda está sem a marca. A conta da tela segue
// a mesma regra, para a confirmação dizer o número certo.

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
