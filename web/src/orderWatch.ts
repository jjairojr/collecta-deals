import type { Order } from "./api";
import { hasTime } from "./format";

// Avisos da tela Pedidos para o balcão (lote 131): o que fazer com o cartão em
// confirmação, com o cancelado cujo QR do Pix ainda pode ser pago e com o pedido pago
// depois de cancelado. Os textos são os do design.md, "Pedidos no balcão".

type Source = Pick<Order, "status" | "paymentMethod" | "mp" | "notes" | "expiresAt" | "replacedBy" | "supersededBy" | "revived">;

// Nota que o servidor grava quando não conseguiu cancelar o Pix (pixcancel.go).
const MAY_STILL_PAY = "pode ainda valer";
// Nota que o servidor grava quando cancelou o Pix no Mercado Pago (pixcancel.go).
const PIX_CANCELLED = /Pix \d+ cancelado no Mercado Pago/;

const spTime = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
const spDay = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });

// untilLabel é "20:43" no mesmo dia e "12/12, 09:10" em outro, pelo relógio de Brasília.
export function untilLabel(iso: string, now: number): string {
  const d = new Date(iso);
  if (!hasTime(iso) || Number.isNaN(d.getTime())) {
    return "";
  }
  const day = spDay.format(d);
  const time = spTime.format(d);
  return day === spDay.format(new Date(now)) ? time : `${day}, ${time}`;
}

// cardConfirming: o cartão ainda está em análise no Mercado Pago ou no banco do cliente.
export function cardConfirming(o: Source): boolean {
  return o.status === "pending" && o.paymentMethod === "card" && (Boolean(o.mp.siteCardOpen) || o.mp.status === "in_process");
}

export const CARD_LINE = "Cartão em confirmação";

export const CARD_BOX =
  "O cartão ainda está em confirmação no Mercado Pago ou no banco do cliente. Não cancele. Se for aprovado, o pedido vira Pago sozinho. Se for recusado, vira Pagamento falhou. Se o cliente perguntar, diga que não precisa pagar de novo.";

export const CARD_CANCEL =
  "O cartão ainda está em confirmação. Se o Mercado Pago aprovar depois, este pedido volta como Pago, ou Sem estoque se o item já tiver saído.";

export type Replaced =
  // O QR do Pix deste pedido ainda pode ser pago: caixa âmbar.
  | { qr: true; until: string; line: string; box: string }
  // O QR já não vale, ou o servidor cancelou o Pix: só a linha cinza. O trocado por um
  // pedido novo (G497) também tem a linha cinza curta na lista (line).
  | { qr: false; box: string; line?: string };

// replacedOf explica o pedido que o servidor cancelou porque o anterior, do mesmo
// cliente, foi pago (replacedBy), ou porque o mesmo cliente fez um pedido novo
// (supersededBy, lote 172). Este não diz "foi pago": o novo pode estar pendente.
export function replacedOf(o: Source, now: number): Replaced | null {
  if (o.status !== "cancelled" || (!o.replacedBy && !o.supersededBy)) {
    return null;
  }
  const why = o.replacedBy
    ? `Cancelado porque o #${o.replacedBy}, do mesmo cliente, foi pago.`
    : `Trocado pelo #${o.supersededBy}, nova tentativa do mesmo cliente.`;
  const notes = o.notes ?? "";
  const open = hasTime(o.expiresAt) && now < Date.parse(o.expiresAt);
  const until = untilLabel(o.expiresAt, now);
  if (open && until && notes.includes(MAY_STILL_PAY) && !PIX_CANCELLED.test(notes)) {
    return {
      qr: true,
      until,
      line: `QR do Pix vale até ${until}`,
      box: `${why} O QR do Pix deste pedido ainda pode ser pago até ${until}. Não entregue nem envie nada por ele. Se ele virar Pago, o cliente pagou duas vezes.`,
    };
  }
  if (!o.replacedBy) {
    return { qr: false, box: `${why} Nada a fazer.`, line: `Trocado pelo #${o.supersededBy}` };
  }
  return { qr: false, box: `${why} Nada a fazer.` };
}

export const PAID_AFTER_CANCEL_LINE = "Pago depois de cancelado";

// supersededPaidLine: a linha cinza "Trocado pelo #N" também no pedido trocado que foi
// pago depois, junto da linha "Pago depois de cancelado".
// O passado para Pago no painel (G920) tem linha própria e não repete o "Trocado pelo".
export function supersededPaidLine(o: Source): string | null {
  if (o.status !== "paid" || o.replacedBy || !o.supersededBy || o.revived) {
    return null;
  }
  return `Trocado pelo #${o.supersededBy}`;
}

// paidAfterCancel: o pedido foi cancelado porque o anterior foi pago, e depois o cliente
// pagou o Pix deste também. O painel só avisa: quem devolve o dinheiro é a loja.
// O pedido trocado por um pedido novo (supersededBy, lote 172) e pago depois também
// avisa. O novo pode estar pendente: o texto nunca diz que ele foi pago.
// O passado para Pago no painel (G920) já passou pelas travas do #M: não volta a avisar.
export function paidAfterCancel(o: Source, pickup: boolean): string | null {
  if (o.status !== "paid" || (!o.replacedBy && !o.supersededBy) || o.revived) {
    return null;
  }
  if (!o.replacedBy) {
    // Texto do Designer (design.md, "Lote 172", parte 4). Com o #N aguardando, enviar este
    // agora dobra o envio se o cliente pagar o #N depois: por isso espera ele expirar.
    const n = o.supersededBy;
    const [send, sendNow] = pickup ? ["entregar", "entregue"] : ["enviar", "envie"];
    return `O cliente pagou este pedido depois de fazer o #${n}. Abra o #${n} antes de ${send}. Se o #${n} também estiver Pago, o cliente pagou duas vezes: pergunte no WhatsApp se quer os dois; se não, ${sendNow} só um e devolva o outro pagamento no Mercado Pago. Se o #${n} estiver Aguardando pagamento, espere ele virar Expirado e então ${sendNow} este.`;
  }
  const keep = `${pickup ? "entregue" : "envie"} só o #${o.replacedBy}`;
  const refund = o.mp.paymentID ? `devolva o pagamento ${o.mp.paymentID}` : "devolva o pagamento deste pedido";
  return `O cliente pagou duas vezes: este pedido foi cancelado porque o #${o.replacedBy} foi pago, e depois ele pagou o Pix deste. Pergunte no WhatsApp se quer os dois. Se não, ${keep} e ${refund} no Mercado Pago.`;
}

// notesRows: a nota longa aparece inteira na caixa de notas.
export function notesRows(notes: string): number {
  return notes.length > 40 ? 4 : 1;
}
