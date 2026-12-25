import { useCallback, useEffect, useMemo, useState } from "react";
import { authorizedEvent, listOrders, type Order } from "./api";
import { extraPayments, extraPaymentsOf, paidAfterCancelPayments, type ExtraPayment } from "./extraPayment";
import { mispaidOf, mispaidOrders, type Mispaid } from "./mispaid";
import { ordersReader } from "./ordersReader";
import { stockWaitOf, stockWaits, type StockWait } from "./stockPending";

const SEEN_KEY = "opdeals.orders.seenAt";
const POLL_MS = 60_000;

function readSeenAt(): number {
  try {
    const value = Number(window.localStorage.getItem(SEEN_KEY));
    return Number.isFinite(value) ? value : 0;
  } catch {
    return 0;
  }
}

function writeSeenAt(value: number): void {
  try {
    window.localStorage.setItem(SEEN_KEY, String(value));
  } catch {
    void 0;
  }
}

export function isNewOrder(order: Order, since: number): boolean {
  if (order.status !== "paid") {
    return false;
  }
  const paid = Date.parse(order.paidAt);
  return Number.isFinite(paid) && paid > since;
}

// newestPaid é até onde a lista já mostrou. Vale a hora do servidor, não a deste
// computador: pedido pago depois da última leitura continua novo.
export function newestPaid(orders: Pick<Order, "status" | "paidAt">[]): number {
  return orders.reduce((newest, o) => {
    const paid = o.status === "paid" ? Date.parse(o.paidAt) : NaN;
    return paid > newest ? paid : newest;
  }, 0);
}

export interface OrderAlerts {
  // A lista de Pedidos e o número do menu saem da mesma leitura.
  orders: Order[];
  loaded: boolean;
  failure: unknown;
  // Pago e sem estoque: fica até alguém repor, devolver o dinheiro ou cancelar.
  noStock: number;
  // Pago e com a baixa no estoque pendente: fica até o servidor conseguir.
  stockWait: StockWait[];
  // Pago com valor diferente do total: fica até cancelar o pedido ou devolver o dinheiro.
  mispaid: Mispaid[];
  // Segundo pagamento aprovado no mesmo pedido: fica até devolver ou marcar como resolvido.
  extra: ExtraPayment[];
  // Cancelado e pago depois (G909): fica até devolver ou marcar como resolvido.
  afterCancel: ExtraPayment[];
  // Pedidos que pedem alguma ação, cada um contado uma vez.
  pending: number;
  fresh: number;
  since: number;
  refresh: () => Promise<void>;
  replace: (updated: Order) => void;
  markSeen: () => void;
}

export function useOrderAlerts(watching: boolean): OrderAlerts {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const [seenAt, setSeenAt] = useState(readSeenAt);
  const [since, setSince] = useState(readSeenAt);
  const [watched, setWatched] = useState(watching);

  // Na hora em que a tela abre, antes de ela marcar a lista como vista.
  if (watching !== watched) {
    setWatched(watching);
    if (watching) {
      setSince(readSeenAt());
    }
  }

  const [refresh] = useState(() =>
    ordersReader(
      listOrders,
      (value) => {
        setOrders(value);
        setLoaded(true);
        setFailure(null);
      },
      setFailure,
    ),
  );

  useEffect(() => {
    refresh();
    const id = window.setInterval(refresh, POLL_MS);
    window.addEventListener("focus", refresh);
    window.addEventListener(authorizedEvent, refresh);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", refresh);
      window.removeEventListener(authorizedEvent, refresh);
    };
  }, [refresh]);

  const replace = useCallback(
    (updated: Order) => {
      setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      refresh();
    },
    [refresh],
  );

  const markSeen = useCallback(() => {
    const seen = Math.max(readSeenAt(), newestPaid(orders));
    writeSeenAt(seen);
    setSeenAt(seen);
  }, [orders]);

  return useMemo(
    () => ({
      orders,
      loaded,
      failure,
      noStock: orders.filter((o) => o.status === "oversold").length,
      stockWait: stockWaits(orders),
      mispaid: mispaidOrders(orders),
      extra: extraPayments(orders),
      afterCancel: paidAfterCancelPayments(orders),
      pending: orders.filter(
        (o) =>
          o.status === "paid" ||
          o.status === "oversold" ||
          stockWaitOf(o) !== null ||
          mispaidOf(o) !== null ||
          extraPaymentsOf(o).length > 0,
      ).length,
      fresh: orders.filter((o) => isNewOrder(o, seenAt)).length,
      since,
      refresh,
      replace,
      markSeen,
    }),
    [orders, loaded, failure, seenAt, since, refresh, replace, markSeen],
  );
}
