import type { Order } from "./api";
import type { ExtraPayment } from "./extraPayment";
import { brl2 } from "./format";

// Textos do pedido pago depois de cancelado (G909). Texto do Designer: design.md, "Rodada
// 21/12 noite · Problemas", bloco "Fechamento", com o ajuste do CEO. Nenhum texto manda
// escrever ao cliente. Hoje o painel não envia pedido cancelado nem cria pedido sem
// cobrança: os dois únicos jeitos de criar pedido são do site e cobram (POST /api/orders e
// o envio do cofre). Com a G920 no ar, as frases do "ainda não envia" mudam.

export function afterCancelTitle(orders: number): string {
  return orders > 1 ? `${orders} pedidos pagos depois de cancelados` : "1 pedido pago depois de cancelado";
}

export function afterCancelItem(p: ExtraPayment): string {
  const paid = p.amount === null ? "(valor não registrado)" : brl2(p.amount);
  return `Pedido #${p.number}: cancelado, depois pagou ${paid}, pagamento ${p.paymentID}`;
}

export const AFTER_CANCEL_ALERT =
  "O pagamento chegou depois que o pedido foi cancelado. O pedido segue cancelado e o estoque não foi separado. O painel ainda não envia esse pedido. Não faça pedido novo pelo site: ele cobra o cliente de novo. Abra o pedido para decidir.";

// Linha da tabela, 10 px e sem quebra.
export function afterCancelLine(p: ExtraPayment): string {
  return p.amount === null ? "Pago após cancelar" : `Pagou ${brl2(p.amount)} após cancelar`;
}

export function afterCancelBoxTitle(p: ExtraPayment): string {
  return `Pago depois de cancelado: ${p.amount === null ? "valor não registrado" : brl2(p.amount)}, nº ${p.paymentID}`;
}

export interface AfterCancelBox {
  // "O cliente tem o #M: abra antes de decidir.", só quando existe o outro pedido.
  other: string | null;
  // 3 parágrafos curtos, um <p> cada.
  paragraphs: string[];
}

// O outro pedido do mesmo cliente (M): o novo que trocou este (supersededBy, #412) ou, sem
// ele, o que foi pago e cancelou este (replacedBy).
export function afterCancelBox(
  p: ExtraPayment,
  pickup: boolean,
  order: Pick<Order, "supersededBy" | "replacedBy">,
): AfterCancelBox {
  const [sends, send] = pickup ? ["entrega", "entregar"] : ["envia", "enviar"];
  const m = order.supersededBy || order.replacedBy;
  return {
    other: m ? `O cliente tem o #${m}: abra antes de decidir.` : null,
    paragraphs: [
      "Este pedido já estava cancelado quando o pagamento chegou. Ele segue cancelado, e o estoque não foi separado. O pagamento fica neste pedido: nunca cobre o cliente de novo.",
      `O painel ainda não ${sends} pedido cancelado e não cria pedido sem cobrança. Não faça pedido novo pelo site para este cliente: o site cobra de novo.`,
      `Para não ${send}, devolva o pagamento nº ${p.paymentID} no Mercado Pago. Para ${send}, deixe este aviso aberto até o painel ganhar a opção de ${send} este pedido.`,
    ],
  };
}
