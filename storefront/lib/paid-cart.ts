// O que já foi pago sai do carrinho (lote 213, G682). Quem paga o Pix no app do banco e não
// volta à aba reencontrava os itens pagos, prontos para pagar de novo. Ao abrir a loja ou
// voltar à aba, esta página pergunta uma vez se o pedido guardado foi pago. Nada espera pela
// resposta, e qualquer outra coisa que não "pago" deixa o carrinho como está.
import { forgetCartOrder, savedCartOrder } from "@/lib/cart-order";
import type { PublicOrder } from "@/lib/checkout";
import { RECENT_MS, boughtFor, recentOrders } from "@/lib/recent-order";

/**
 * Nas primeiras 2 h, uma pergunta por minuto em cada página aberta. A leitura de um pedido
 * pendente com Pix do site pode ir ao Mercado Pago (internal/api/pixread.go).
 */
export const ASK_EVERY_MS = 60 * 1000;
/**
 * O servidor para de procurar o pagamento 72 h depois do vencimento (internal/api/paymentcheck.go,
 * paymentCheckMaxAge), e o pedido vence 2 h depois de criado. Passado isso, a última pergunta
 * que o servidor responde sem "pago" (pendente, recusado, estornado, 404, 503...) esquece o
 * pedido guardado e a pergunta para. Sem conexão, nada é esquecido.
 */
export const GIVE_UP_MS = RECENT_MS + 72 * 60 * 60 * 1000;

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

/**
 * O número do pedido quando ele está pago; "unpaid" para qualquer outra resposta do servidor,
 * erro HTTP incluído; nulo quando diz pago sem número. Sem conexão, o fetch joga o erro.
 */
async function fetchPaid(id: string): Promise<number | "unpaid" | null> {
  const res = await fetch(`/api/pedido/${id}`, { cache: "no-store" });
  const order = res.ok ? ((await res.json().catch(() => null)) as Partial<PublicOrder> | null) : null;
  if (!order || !boughtFor(order.status)) {
    return "unpaid";
  }
  return Number.isInteger(order.number) ? (order.number as number) : null;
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
  // A última pergunta das primeiras 2 h nesta página: pedido e hora.
  let askedAt = { id: "", at: 0 };
  return async (path) => {
    const saved = savedCartOrder();
    if (asking || !saved || isEmpty() || askedByPage(saved.id, path)) {
      return;
    }
    const now = Date.now();
    const until = (saved.at ?? 0) + RECENT_MS;
    const late = now >= until;
    if (late ? askedLate === saved.id : askedAt.id === saved.id && now - askedAt.at < ASK_EVERY_MS) {
      return;
    }
    askedLate = late ? saved.id : "";
    askedAt = late ? { id: "", at: 0 } : { id: saved.id, at: now };
    asking = true;
    try {
      const answer = await fetchPaid(saved.id);
      if (answer === "unpaid") {
        // Só o mesmo pedido: se outro foi criado enquanto a resposta vinha, ele fica.
        if (now - (saved.at ?? 0) >= GIVE_UP_MS && savedCartOrder()?.id === saved.id) {
          forgetCartOrder();
        }
        return;
      }
      const left = answer === null ? null : settle(saved.id);
      if (answer !== null && left) {
        onPaid({ number: answer, rest: left.rest, link: late ? undefined : { id: saved.id, until } });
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
