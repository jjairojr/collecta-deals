// Lote 178: marcar a compra inteira como entregue. O servidor marca todo lote
// da compra que tem quantidade e ainda está sem a marca. A conta da tela segue
// a mesma regra, para a confirmação dizer o número certo. Textos do Designer
// (design.md, "Lote 178 (G579)").

import type { DeliveredCount } from "./api";
import { ApiError } from "./errors";

export interface DeliveryRow {
  delivered?: boolean;
  qty: number;
}

export interface ToDeliver {
  lots: number;
  units: number;
  // Itens com unidade que já têm a marca: o servidor não muda a data deles.
  already: number;
}

export function toDeliver(items: DeliveryRow[]): ToDeliver {
  let lots = 0;
  let units = 0;
  let already = 0;
  for (const it of items) {
    if (it.qty <= 0) {
      continue;
    }
    if (it.delivered) {
      already++;
    } else {
      lots++;
      units += it.qty;
    }
  }
  return { lots, units, already };
}

// G587: o servidor marca todo lote da compra, também o que o filtro da tela
// esconde (o lote vendido, com o filtro padrão "Em estoque"). Por isso a conta
// usa os itens da compra inteira, não a lista filtrada do cartão.
export function purchaseLots<T>(id: string, all: { id: string; items: T[] }[], shown: T[]): T[] {
  return all.find((o) => o.id === id)?.items ?? shown;
}

export const DELIVER_ALL_LABEL = "Marcar compra inteira como entregue";
// Celular: "Marcar tudo como entregue" passa da borda do cartão abaixo de ~388 px
// (medido a 360 e 375). O texto inteiro fica no title do botão.
export const DELIVER_ALL_SHORT = "Marcar tudo";

// Compra antiga: 8 dias ou mais, contados pelo dia do calendário, não pela hora.
export const OLD_PURCHASE_DAYS = 8;

// Dias entre a data da compra (AAAA-MM-DD) e o dia de hoje no relógio local.
export function purchaseAgeDays(date: string, today: Date): number | null {
  const m = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) {
    return null;
  }
  const bought = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((now - bought) / 86_400_000);
}

function dayMonth(date: string): string | null {
  const m = date.match(/^\d{4}-(\d{2})-(\d{2})$/);
  return m ? `${m[2]}/${m[1]}` : null;
}

export function deliverAllConfirm(p: ToDeliver, date: string | undefined, today: Date): string {
  const age = date ? purchaseAgeDays(date, today) : null;
  const old = age !== null && age >= OLD_PURCHASE_DAYS;
  const day = date ? dayMonth(date) : null;
  const from = day ? `da compra de ${day}` : "desta compra";
  const what = p.lots === 1 ? `1 item ${from} como entregue` : `${p.lots} itens ${from} como entregues`;
  const un = p.units !== p.lots ? ` (${p.units} un.)` : "";
  let ask = `Marcar ${what}${un}?`;
  if (p.already === 1) {
    ask += " 1 já está entregue e não muda.";
  } else if (p.already > 1) {
    ask += ` ${p.already} já estão entregues e não mudam.`;
  }
  let keep = "A data de entrega fica a de hoje e não dá para desfazer pela tela.";
  if (!old) {
    keep += " Produto que chega à loja pela 1ª vez vira novidade do cupom por 48 h.";
  }
  const parts = [ask, keep];
  if (old) {
    parts.unshift(
      "Atenção: essa compra tem mais de 7 dias. Os itens podem aparecer como novidade no cupom por 48 h. Marque só se ela chegou agora.",
    );
  }
  return parts.join("\n\n");
}

export function deliverAllDone(r: DeliveredCount): string {
  if (r.marked === 0) {
    const none =
      r.already === 0
        ? "Nada mudou."
        : r.already === 1
          ? "Nada mudou: o item já estava entregue."
          : `Nada mudou: os ${r.already} itens já estavam entregues.`;
    return r.skipped > 0 ? `${none} ${skippedText(r.skipped)}` : none;
  }
  const parts = [r.marked === 1 ? "1 item marcado como entregue." : `${r.marked} itens marcados como entregues.`];
  if (r.already > 0) {
    parts.push(r.already === 1 ? "1 já estava entregue." : `${r.already} já estavam entregues.`);
  }
  if (r.skipped > 0) {
    parts.push(skippedText(r.skipped));
  }
  return parts.join(" ");
}

function skippedText(n: number): string {
  return n === 1 ? "1 sem unidade ficou de fora." : `${n} sem unidade ficaram de fora.`;
}

// Erro fixo no lugar da mensagem crua do servidor. Cada livro grava de uma vez:
// o que já foi marcado fica, e repetir não muda a data dele.
export function deliverAllError(err: unknown): string {
  if (err instanceof ApiError && err.status === 404) {
    return "Essa compra não existe mais. Atualize a página.";
  }
  return "Não deu para marcar a compra inteira. Parte pode já ter sido marcada. Toque de novo: o que já foi marcado não muda de data.";
}
