import type { Order } from "./api";

// Pagamento aprovado além do que vale para o pedido: o cliente pagou duas vezes. O
// servidor só escreve "pagamento duplicado N" nas notas e guarda a tentativa.
export interface ExtraPayment {
  number: number;
  paymentID: number;
  // null: o valor não ficou registrado.
  amount: number | null;
  // O pedido já estava cancelado quando este pagamento chegou (G909): não é um pagamento a
  // mais, é o único. Tem aviso, linha e caixa próprios.
  afterCancel: boolean;
}

type Source = Pick<Order, "number" | "status" | "mp" | "notes" | "stockPending">;

function noted(notes: string | undefined): number[] {
  return [...(notes ?? "").matchAll(/pagamento duplicado (\d+)/g)].map((m) => Number(m[1]));
}

export function settledNote(paymentID: number): string {
  return `pagamento ${paymentID} resolvido`;
}

// withSettled escreve nas notas que o pagamento a mais foi resolvido. É o que tira o
// aviso quando a loja combina outra coisa com o cliente em vez de devolver.
export function withSettled(notes: string, paymentID: number): string {
  const text = notes.trim();
  return text === "" ? settledNote(paymentID) : `${text}; ${settledNote(paymentID)}`;
}

// settledDraft é o que fica no campo de notas depois de marcar como resolvido. O que estava
// digitado e não salvo continua lá, já com o "resolvido": sem ele, salvar a nota depois
// apagaria a marca e o aviso voltaria.
export function settledDraft(typed: string | null, saved: string, paymentID: number): string | null {
  return typed === null || typed.trim() === saved.trim() ? null : withSettled(typed, paymentID);
}

// A nota que o servidor escreve no cancelado pago depois (G909). O fim de número faz o
// pagamento 8 não casar com a nota do 80. Sem a frase (nota antiga), segue como a mais.
function paidAfterCancelNoted(notes: string | undefined, paymentID: number): boolean {
  return new RegExp(`pago depois de cancelado: pagamento duplicado ${paymentID}(?!\\d)`).test(notes ?? "");
}

function isSettled(notes: string | undefined, paymentID: number): boolean {
  return new RegExp(`pagamento ${paymentID} resolvido`, "i").test(notes ?? "");
}

// O que entrou a mais e ainda está com a loja: sai quando o Mercado Pago avisa a devolução
// daquele pagamento, ou quando alguém marca como resolvido.
export function extraPaymentsOf(order: Source): ExtraPayment[] {
  // Com "Pagamento falhou" quem avisa é o valor diferente. Pendente com a baixa esperando já
  // foi pago: o segundo pagamento conta.
  const unpaid = order.status === "pending" && !order.stockPending;
  if (order.status === "failed" || unpaid || order.status === "expired") {
    return [];
  }
  const attempts = order.mp.attempts ?? [];
  const duplicates = noted(order.notes);
  // Cancelar resolve o pagamento com valor diferente, que pode ter ficado como tentativa
  // solta. No cancelado só conta o que o servidor anotou como duplicado.
  const counted = attempts.filter((a) => order.status !== "cancelled" || duplicates.includes(a.paymentID));
  // O pagamento do próprio pedido não é a mais. No cancelado ele só vale como do pedido se
  // foi aprovado antes de cancelar: o Pix do próprio pedido pago depois de cancelado fica
  // anotado como duplicado e vai para Problemas (G909).
  // A marca da baixa de antes da G909 deixou o pagamento como do pedido, aprovado; o
  // servidor anota "pago depois de cancelado" e a nota manda (decisão do CEO, 24/12).
  const parkedOwn = (id: number) => new RegExp(`pago depois de cancelado: pagamento duplicado ${id}\\b`).test(order.notes ?? "");
  const own = (id: number) =>
    id === order.mp.paymentID && (order.status !== "cancelled" || (order.mp.status === "approved" && !parkedOwn(id)));
  const extras = counted
    .filter((a) => a.status === "approved" && !own(a.paymentID))
    .map((a) => ({ number: order.number, paymentID: a.paymentID, amount: a.amountBRL ?? null }));
  // Nota de antes do registro das tentativas.
  const old = [...new Set(duplicates)]
    .filter((id) => !own(id) && !attempts.some((a) => a.paymentID === id))
    .map((id) => ({ number: order.number, paymentID: id, amount: null }));
  return [...extras, ...old]
    .filter((e) => !isSettled(order.notes, e.paymentID))
    .map((e) => ({ ...e, afterCancel: order.status === "cancelled" && paidAfterCancelNoted(order.notes, e.paymentID) }));
}

// Pagamentos a mais de verdade, para o aviso "pagamento a mais". O pago depois de cancelado
// tem aviso próprio (paidAfterCancelPayments): um aviso nunca mistura os dois casos.
export function extraPayments(orders: Order[]): ExtraPayment[] {
  return orders.flatMap(extraPaymentsOf).filter((e) => !e.afterCancel);
}

export function paidAfterCancelPayments(orders: Order[]): ExtraPayment[] {
  return orders.flatMap(extraPaymentsOf).filter((e) => e.afterCancel);
}
