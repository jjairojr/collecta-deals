// O que já foi pago sai do carrinho (lote 213, G682). Quem paga o Pix no app do banco e não
// volta à aba reencontrava os itens pagos, prontos para pagar de novo. Ao abrir a loja ou
// voltar à aba, esta página pergunta uma vez se o pedido guardado foi pago. Nada espera pela
// resposta, e qualquer outra coisa que não "pago" deixa o carrinho como está.
import { savedCartOrder } from "@/lib/cart-order";
import type { PublicOrder } from "@/lib/checkout";
import { RECENT_MS, boughtFor, recentOrders } from "@/lib/recent-order";

/** Fica só na memória da página, até a pessoa abrir o carrinho e sair dele. */
export interface PaidNotice {
  number: number;
  /** Algum item continuou no carrinho. */
  rest: boolean;
  /** O link do pedido vale até esta hora: as primeiras 2 h. */
  link?: { id: string; until: number };
}

/** A página do pedido e o checkout das primeiras 2 h já conferem este pedido. */
function askedByPage(id: string, path: string): boolean {
  return path.startsWith(`/pedido/${id}`) || (path === "/checkout" && recentOrders()[0]?.id === id);
}

async function fetchPaid(id: string): Promise<number | null> {
  const res = await fetch(`/api/pedido/${id}`, { cache: "no-store" });
  const order = res.ok ? ((await res.json().catch(() => null)) as Partial<PublicOrder> | null) : null;
  return order && boughtFor(order.status) && Number.isInteger(order.number) ? (order.number as number) : null;
}

/**
 * Devolve a função que pergunta, para chamar a cada abertura e a cada volta à aba. `settle`
 * tira os itens e diz se algum saiu e se sobrou algo; nulo quando nada saiu.
 */
export function paidCartCheck({
  isEmpty,
  settle,
  onPaid,
}: {
  isEmpty: () => boolean;
  settle: (id: string) => { rest: boolean } | null;
  onPaid: (notice: PaidNotice) => void;
}): (path: string) => Promise<void> {
  let asking = false;
  // Depois de 2 h, uma pergunta por pedido nesta página aberta: a consulta de um pedido sem
  // pagamento pode ir ao Mercado Pago. Só na memória: nada novo fica no aparelho.
  let askedLate = "";
  return async (path) => {
    const saved = savedCartOrder();
    if (asking || !saved || isEmpty() || askedByPage(saved.id, path)) {
      return;
    }
    const until = (saved.at ?? 0) + RECENT_MS;
    const late = Date.now() >= until;
    if (late && askedLate === saved.id) {
      return;
    }
    askedLate = late ? saved.id : "";
    asking = true;
    try {
      const number = await fetchPaid(saved.id);
      const left = number === null ? null : settle(saved.id);
      if (number !== null && left) {
        onPaid({ number, rest: left.rest, link: late ? undefined : { id: saved.id, until } });
      }
    } catch {
      // Sem conexão: o carrinho fica como está.
    } finally {
      asking = false;
    }
  };
}

/** A frase do carrinho. No checkout vazio vai só a primeira parte, sem o "resto". */
export function paidText(notice: PaidNotice, rest = false): string {
  const text = `Seu pedido #${notice.number} já está pago. O que você comprou nele saiu do carrinho.`;
  return rest ? `${text} O resto continua aqui.` : text;
}
