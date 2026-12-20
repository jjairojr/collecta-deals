import type { PublicOrder, PublicOrderLine } from "@/lib/checkout";
import { MAX_LINK_LINES, type CartRef } from "@/lib/inapp";
import { retryAction } from "@/lib/order-retry";

// Lote 242 (G754): o pedido que venceu, ou foi recusado e só oferecia o carrinho, mostra os
// itens e leva todos ao checkout em um toque. Antes, quem abria o link do WhatsApp em outro
// navegador achava o carrinho vazio. Textos do Designer, 15/12.

/** Os itens que dá para comprar de novo; `null` deixa a tela de sempre. O servidor só manda o
 *  SKU quando o pedido não segura mais o estoque e ninguém pagou nem ainda pode pagar por ele. */
export function buyAgainLines(
  order: Pick<PublicOrder, "status" | "lines" | "siteRefusal" | "cardForm" | "initPoint">,
): CartRef[] | null {
  const over = order.status === "expired" || (order.status === "failed" && retryAction(order).kind === "cart");
  const lines = order.lines.flatMap((l) => (l.sku ? [{ sku: l.sku, qty: l.qty }] : []));
  // O link leva até 20 linhas: com mais, as outras sumiriam sem aviso.
  return over && lines.length > 0 && lines.length === order.lines.length && lines.length <= MAX_LINK_LINES
    ? lines
    : null;
}

export interface AgainLine extends PublicOrderLine {
  /** Quanto vai para o carrinho agora; 0 quando esgotou. */
  take: number;
  /** No lugar do detalhe do item, quando algo mudou. */
  note?: string;
}

export interface AgainView {
  title: string;
  text: string;
  /** O que ficou de fora ou vai em menor quantidade. Vazio quando vai tudo, ou nada. */
  missing: string;
  soldOut: boolean;
  /** Os esgotados no fim. */
  lines: AgainLine[];
  cart: CartRef[];
}

const left = (n: number) => `Só ${n === 1 ? "restou" : "restaram"} ${n}`;

/** A tela inteira. `stock` nulo: a loja não respondeu quanto há, e o checkout confere. */
export function buyAgainView(
  order: Pick<PublicOrder, "number" | "status" | "lines">,
  refs: CartRef[],
  stock: Record<string, number> | null,
): AgainView {
  const all = order.lines.map((l, i): AgainLine => {
    const take = Math.min(l.qty, Math.max(0, stock?.[refs[i].sku] ?? l.qty));
    const note = take === 0 ? "Esgotou" : take < l.qty ? `${left(take)}. Você pediu ${l.qty}.` : undefined;
    return { ...l, take, note };
  });
  const gone = all.filter((l) => l.take === 0);
  const cut = all.filter((l) => l.take > 0 && l.take < l.qty);
  const soldOut = gone.length === all.length;
  const missing = soldOut
    ? []
    : [
        ...(gone.length === 1 ? [`${gone[0].name} esgotou e ficou de fora.`] : []),
        ...(gone.length > 1 ? [`${gone.length} itens esgotaram e ficaram de fora.`] : []),
        ...(cut.length === 1 ? [`${left(cut[0].take)} de ${cut[0].name}.`] : []),
        ...(cut.length > 1 ? [`${cut.length} itens têm menos unidades do que você pediu.`] : []),
      ];
  const which = soldOut ? "gone" : missing.length > 0 ? "part" : stock ? "all" : "unknown";
  const one = all.length === 1;
  const refused = order.status === "failed";
  const now = "Preço e estoque de agora.";
  const late = `O prazo para pagar o pedido #${order.number} acabou`;
  const here = one ? "Seu item ainda está aqui" : "Seus itens ainda estão aqui";
  const ask = "Fale com a gente no WhatsApp para saber se volta.";
  const next = "O próximo passo mostra o preço e o que ainda temos.";
  const title = {
    all: here,
    part: "Parte do pedido ainda está aqui",
    gone: one ? "Seu item esgotou" : "Seus itens esgotaram",
    unknown: "Compre de novo em um toque",
  }[which];
  const text = refused
    ? `O Mercado Pago recusou o pagamento. Nada foi cobrado. ${
        {
          all: `${here}: compre de novo em um toque e escolha como pagar. ${now}`,
          part: `Dá para comprar de novo o que ainda temos e escolher como pagar. ${now}`,
          gone: `${one ? "O item esgotou" : "Os itens esgotaram"}. ${ask}`,
          unknown: `Compre de novo e escolha como pagar. ${next}`,
        }[which]
      }`
    : {
        all: `${late}, mas dá para comprar de novo em um toque. ${now}`,
        part: `${late}, mas dá para comprar de novo o que ainda temos. ${now}`,
        gone: `${late} e não sobrou nenhum item dele na loja. ${ask}`,
        unknown: `${late}. ${next}`,
      }[which];
  return {
    title: refused ? "O pagamento não foi aprovado" : title,
    text,
    missing: missing.join(" "),
    soldOut,
    lines: [...all.filter((l) => l.take > 0), ...gone],
    cart: all.flatMap((l, i) => (l.take > 0 ? [{ sku: refs[i].sku, qty: l.take }] : [])),
  };
}
