import type { Order } from "./api";
import { fullStamp } from "./format";

// O dinheiro entrou e o servidor não conseguiu dar baixa no estoque. O pedido continua
// "pending" e o servidor tenta de novo sozinho: aqui só se mostra e se diz o que não fazer.
type Source = Pick<Order, "number" | "status" | "stockPending">;

export interface StockWait {
  number: number;
  // Desde quando o dinheiro está parado, no relógio de quem lê.
  since: string;
  tries: number;
}

export const STOCK_WAIT_LABEL = "Pago, baixa pendente";

export const STOCK_WAIT_RULE =
  "O servidor tenta a baixa de novo sozinho. Antes de devolver o dinheiro ou prometer prazo, confira a prateleira. Não dê baixa à mão: a venda pode contar duas vezes.";

export function stockWaitOf(order: Source): StockWait | null {
  const mark = order.stockPending;
  if (order.status !== "pending" || !mark) {
    return null;
  }
  return { number: order.number, since: fullStamp(mark.since), tries: mark.tries };
}

export function stockWaits(orders: Source[]): StockWait[] {
  return orders.map(stockWaitOf).filter((w) => w !== null);
}

export function stockWaitLine(w: StockWait): string {
  return `desde ${w.since}, ${w.tries} ${w.tries === 1 ? "tentativa" : "tentativas"}`;
}
