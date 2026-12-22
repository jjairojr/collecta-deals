import type { Order, OrderStatus } from "./api";
import type { ExtraPayment } from "./extraPayment";
import { brl2 } from "./format";

// Textos do pedido pago depois de cancelado (G909, G920). Texto do Designer: design.md, "Rodada
// 21/12 noite · Problemas", bloco "Fechamento", com o ajuste do CEO. Com a G920, o painel passa
// esse pedido para Pago (PATCH status "paid"); o servidor confere a nota, o valor, o estoque e o
// #M antes, e recusa com o motivo. Nenhum texto manda escrever ao cliente. Os dois únicos jeitos
// de criar pedido são do site e cobram (POST /api/orders e o envio do cofre): por isso o texto
// segue proibindo pedido novo pelo site.

export function afterCancelTitle(orders: number): string {
  return orders > 1 ? `${orders} pedidos pagos depois de cancelados` : "1 pedido pago depois de cancelado";
}

export function afterCancelItem(p: ExtraPayment): string {
  const paid = p.amount === null ? "(valor não registrado)" : brl2(p.amount);
  return `Pedido #${p.number}: cancelado, depois pagou ${paid}, pagamento ${p.paymentID}`;
}

export const AFTER_CANCEL_ALERT =
  "O pagamento chegou depois que o pedido foi cancelado. O pedido segue cancelado e o estoque não foi separado. Não faça pedido novo pelo site: ele cobra o cliente de novo. Abra o pedido para decidir entre passar para Pago e devolver o pagamento.";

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

type BoxOrder = Pick<Order, "supersededBy" | "replacedBy" | "vault" | "vaultShip">;

// O cofre fica de fora da G920: o servidor recusa e o painel não mostra a opção.
export function fromVault(order: Pick<Order, "vault" | "vaultShip">): boolean {
  return Boolean(order.vault || order.vaultShip);
}

const verbs = (pickup: boolean) => (pickup ? ["entrega", "entregar"] : ["envia", "enviar"]);

// O outro pedido do mesmo cliente (M): o novo que trocou este (supersededBy, #412) ou, sem
// ele, o que foi pago e cancelou este (replacedBy).
export function afterCancelBox(p: ExtraPayment, pickup: boolean, order: BoxOrder): AfterCancelBox {
  const [, send] = verbs(pickup);
  const m = order.supersededBy || order.replacedBy;
  const second = fromVault(order)
    ? "O painel não passa pedido do cofre para Pago. Não faça pedido novo pelo site para este cliente: o site cobra de novo."
    : `Para ${send}, mude o status para Pago. O painel confere o valor e o estoque, separa os itens e diz o motivo se não der. Não faça pedido novo pelo site para este cliente: o site cobra de novo.`;
  return {
    other: m ? `O cliente tem o #${m}: abra antes de decidir.` : null,
    paragraphs: [
      "Este pedido já estava cancelado quando o pagamento chegou. Ele segue cancelado, e o estoque não foi separado. O pagamento fica neste pedido: nunca cobre o cliente de novo.",
      second,
      `Para não ${send}, devolva o pagamento nº ${p.paymentID} no Mercado Pago. Passado para Pago, o cliente não recebe mensagem automática deste pedido${pickup ? "" : ", nem o rastreio"}.`,
    ],
  };
}

// canRevive: o cancelado com pagamento pago depois de cancelado ganha a opção Pago (G920).
// Quem decide é o servidor; aqui só não se mostra o que ele sempre recusa.
export function canRevive(order: Pick<Order, "status" | "vault" | "vaultShip">, extra: ExtraPayment[]): boolean {
  return order.status === "cancelled" && !fromVault(order) && extra.some((p) => p.afterCancel);
}

// Pergunta antes de passar para Pago.
export function reviveQuestion(order: Pick<Order, "number"> & BoxOrder, p: ExtraPayment, pickup: boolean): string {
  const m = order.supersededBy || order.replacedBy;
  const paid = p.amount === null ? "" : ` (${brl2(p.amount)})`;
  return [
    `Passar o pedido #${order.number} de Cancelado para Pago, com o pagamento nº ${p.paymentID}${paid}?`,
    `O painel separa os itens agora. O cliente não recebe mensagem automática deste pedido${pickup ? "" : ", nem o rastreio"}.`,
    m ? `Abra o #${m} antes: se ele também estiver pago, o cliente pagou os dois.` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

// Os status em que o #M conta como pago para a G920 (revive.go, replacementBlocks).
const paidLike: OrderStatus[] = ["paid", "oversold", "shipped", "delivered", "vault"];

// Nestes o #M já saiu para o cliente ou está no cofre: o texto nunca manda devolver o
// pagamento do #M, só o deste pedido.
const alreadyOut: Partial<Record<OrderStatus, string>> = {
  shipped: "já foi enviado ao cliente",
  delivered: "já foi entregue ao cliente",
  vault: "já está no cofre do cliente",
};

function sentence(text: string): string {
  const t = text.trim();
  if (t === "") {
    return t;
  }
  const first = t.charAt(0).toUpperCase() + t.slice(1);
  return /[.!?]$/.test(first) ? first : `${first}.`;
}

// reviveRefusal: o motivo da recusa do servidor, com o que fazer. O que não for conhecido
// aparece como veio, só com maiúscula e ponto.
export function reviveRefusal(
  reason: string,
  p: ExtraPayment | null,
  pickup: boolean,
  others: Pick<Order, "number" | "status">[],
): string {
  const [, send] = verbs(pickup);
  const refund = p ? ` Para não ${send}, devolva o pagamento nº ${p.paymentID} no Mercado Pago.` : "";
  const cancelFirst = /^cancele o #(\d+) antes$/.exec(reason.trim());
  if (cancelFirst) {
    const m = Number(cancelFirst[1]);
    const status = others.find((o) => o.number === m)?.status;
    if (status === "pending") {
      return `O #${m} ainda aguarda pagamento. Cancele o #${m} antes de passar este para Pago: senão o cliente pode pagar os dois.`;
    }
    if (status && paidLike.includes(status)) {
      const own = p ? `devolva o pagamento nº ${p.paymentID}, deste pedido, no Mercado Pago` : "devolva o pagamento deste pedido no Mercado Pago";
      const out = alreadyOut[status];
      if (out) {
        const twice = status === "vault" ? "cobrar a mesma compra" : send;
        return `O #${m} ${out}, e ele pagou os dois. Para não ${twice} duas vezes, ${own}.`;
      }
      return `O #${m} também está pago: o cliente pagou os dois. Escolha qual dos dois pagamentos devolver. Para ${send} este, devolva antes o pagamento do #${m} no Mercado Pago. Para ficar com o #${m}, ${own}.`;
    }
    return `Cancele o #${m} antes de passar este para Pago.`;
  }
  const missing = /^não achei o #(\d+), que trocou este pedido/.exec(reason.trim());
  if (missing) {
    return `O #${missing[1]}, do mesmo cliente, não apareceu. Atualize a página e abra o #${missing[1]} antes de passar este para Pago.`;
  }
  if (/valores diferentes$/.test(reason.trim())) {
    return `${sentence(reason)} O painel só passa para Pago com o valor igual ao do pedido.${refund}`;
  }
  if (/^sem estoque livre/.test(reason.trim()) || /dê entrada no estoque antes de passar o pedido para Pago$/.test(reason.trim())) {
    return `${sentence(reason)} Nada foi separado.${refund}`;
  }
  return sentence(reason);
}

// Pedido passado de cancelado para Pago no painel (G920): linha na tabela e caixa no pedido
// aberto, no lugar do aviso de pago depois de cancelado.
export const REVIVED_LINE = "Pago no painel após cancelar";

export function revivedBox(order: Pick<Order, "revived">, pickup: boolean): string | null {
  const r = order.revived;
  if (!r) {
    return null;
  }
  const when = new Date(r.at);
  const at = Number.isNaN(when.getTime())
    ? ""
    : ` em ${when.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "")}`;
  return `Passado de cancelado para Pago no painel${at}, com o pagamento nº ${r.paymentID}. O cliente não recebe mensagem automática deste pedido${pickup ? "" : ", nem o rastreio"}.`;
}
