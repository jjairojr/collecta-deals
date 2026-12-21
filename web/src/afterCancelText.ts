import type { Order } from "./api";
import type { ExtraPayment } from "./extraPayment";
import { brl2 } from "./format";

// Textos do pedido pago depois de cancelado (G909). Texto do Designer: design.md, "Rodada
// 21/12 noite · Problemas". Nenhum texto manda escrever ao cliente.

export function afterCancelTitle(orders: number): string {
  return orders > 1 ? `${orders} pedidos pagos depois de cancelados` : "1 pedido pago depois de cancelado";
}

export function afterCancelItem(p: ExtraPayment): string {
  const paid = p.amount === null ? "(valor não registrado)" : brl2(p.amount);
  return `Pedido #${p.number}: cancelado, depois pagou ${paid}, pagamento ${p.paymentID}`;
}

export const AFTER_CANCEL_ALERT =
  "O pagamento chegou depois que o pedido foi cancelado. O pedido segue cancelado e o estoque não foi separado. A loja decide entre enviar e devolver o pagamento no Mercado Pago. Depois, abra o pedido e use “Já resolvi”.";

// Linha da tabela, 10 px e sem quebra.
export function afterCancelLine(p: ExtraPayment): string {
  return p.amount === null ? "Pago após cancelar" : `Pagou ${brl2(p.amount)} após cancelar`;
}

export function afterCancelBoxTitle(p: ExtraPayment): string {
  return `Pago depois de cancelado: ${p.amount === null ? "valor não registrado" : brl2(p.amount)}, nº ${p.paymentID}`;
}

// O outro pedido do mesmo cliente: o novo que trocou este (supersededBy, #412) ou o que
// foi pago e cancelou este (replacedBy).
export function afterCancelBox(
  p: ExtraPayment,
  pickup: boolean,
  order: Pick<Order, "supersededBy" | "replacedBy">,
): string {
  const send = pickup ? "entregar" : "enviar";
  const text = `Este pedido já estava cancelado quando o pagamento chegou. Ele segue cancelado, e o estoque não foi separado. A loja decide: ${send} (confira o estoque antes) ou devolver o ${p.paymentID} no Mercado Pago.`;
  const other = order.supersededBy || order.replacedBy;
  return other ? `${text} O cliente tem o #${other}: abra antes de decidir.` : text;
}
