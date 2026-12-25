import { CircleDollarSign, Copy, PackageSearch, PackageX, type LucideIcon } from "lucide-react";
import { AFTER_CANCEL_ALERT, afterCancelItem, afterCancelTitle } from "../afterCancelText";
import { brl2 } from "../format";
import type { ExtraPayment } from "../extraPayment";
import type { Mispaid } from "../mispaid";
import { STOCK_WAIT_RULE, stockWaitLine, type StockWait } from "../stockPending";
import { Button } from "./ui/button";

// Aviso vermelho de pedido que tem dinheiro de cliente parado. Sem onOpen não há botão.
function OrderAlert({
  icon: Icon,
  title,
  action,
  onOpen,
  children,
}: {
  icon: LucideIcon;
  title: string;
  action: string;
  onOpen?: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border-[3px] border-rose-500 bg-rose-950/40 px-4 py-3"
    >
      <div className="flex min-w-0 flex-1 basis-64 items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-outline bg-rose-500 text-white">
          <Icon className="h-[18px] w-[18px]" />
        </span>
        <div>
          <div className="font-display text-base font-extrabold text-fg">{title}</div>
          <div className="text-xs text-rose-200">{children}</div>
        </div>
      </div>
      {onOpen && (
        <Button variant="primary" size="sm" onClick={onOpen}>
          {action}
        </Button>
      )}
    </div>
  );
}

export function NoStockAlert({ count, action, onOpen }: { count: number; action: string; onOpen: () => void }) {
  return (
    <OrderAlert
      icon={PackageX}
      title={`${count} ${count > 1 ? "pedidos pagos sem estoque" : "pedido pago sem estoque"}`}
      action={action}
      onOpen={onOpen}
    >
      O cliente já pagou e falta item. Reponha ou devolva o dinheiro, e mude o status do pedido.
    </OrderAlert>
  );
}

const MAX_LISTED = 3;

export function StockWaitAlert({ orders, action, onOpen }: { orders: StockWait[]; action: string; onOpen?: () => void }) {
  const rest = orders.length - MAX_LISTED;
  return (
    <OrderAlert
      icon={PackageSearch}
      title={`${orders.length} ${orders.length > 1 ? "pedidos pagos com a baixa pendente" : "pedido pago com a baixa pendente"}`}
      action={action}
      onOpen={onOpen}
    >
      <ul className="font-semibold text-fg">
        {orders.slice(0, MAX_LISTED).map((o) => (
          <li key={o.number}>
            Pedido #{o.number}: {stockWaitLine(o)}
          </li>
        ))}
        {rest > 0 && <li>e mais {rest}</li>}
      </ul>
      <p className="mt-1">O dinheiro entrou, mas o estoque não baixou. {STOCK_WAIT_RULE}</p>
    </OrderAlert>
  );
}

export function MispaidAlert({ orders, action, onOpen }: { orders: Mispaid[]; action: string; onOpen?: () => void }) {
  const plural = orders.length > 1;
  const rest = orders.length - MAX_LISTED;
  return (
    <OrderAlert
      icon={CircleDollarSign}
      title={`${orders.length} ${plural ? "pedidos pagos com valor diferente" : "pedido pago com valor diferente"}`}
      action={action}
      onOpen={onOpen}
    >
      <ul className="font-semibold text-fg">
        {orders.slice(0, MAX_LISTED).map((o) => (
          <li key={o.number}>
            Pedido #{o.number}: {o.paid === null ? "valor pago não registrado" : `pagou ${brl2(o.paid)}`}, total {brl2(o.total)}
          </li>
        ))}
        {rest > 0 && <li>e mais {rest}</li>}
      </ul>
      <p className="mt-1">
        O dinheiro entrou, mas o pedido ficou como “Pagamento falhou” e o estoque não baixou. O aviso sai quando o pedido for
        cancelado ou o dinheiro for devolvido no Mercado Pago. Cancelar aqui não devolve o dinheiro.
      </p>
    </OrderAlert>
  );
}

// Pedido cancelado que foi pago depois (G909). Mesma moldura do pagamento a mais, aviso
// separado: nesse pedido o pagamento é o único, não um a mais.
export function PaidAfterCancelAlert({
  payments,
  action,
  onOpen,
}: {
  payments: ExtraPayment[];
  action: string;
  onOpen?: () => void;
}) {
  const rest = payments.length - MAX_LISTED;
  return (
    <OrderAlert
      icon={CircleDollarSign}
      title={afterCancelTitle(new Set(payments.map((p) => p.number)).size)}
      action={action}
      onOpen={onOpen}
    >
      <ul className="font-semibold text-fg">
        {payments.slice(0, MAX_LISTED).map((p) => (
          <li key={p.paymentID}>{afterCancelItem(p)}</li>
        ))}
        {rest > 0 && <li>e mais {rest}</li>}
      </ul>
      <p className="mt-1">{AFTER_CANCEL_ALERT}</p>
    </OrderAlert>
  );
}

export function ExtraPaymentAlert({
  payments,
  action,
  onOpen,
}: {
  payments: ExtraPayment[];
  action: string;
  onOpen?: () => void;
}) {
  const orders = new Set(payments.map((p) => p.number)).size;
  const rest = payments.length - MAX_LISTED;
  return (
    <OrderAlert
      icon={Copy}
      title={`${orders} ${orders > 1 ? "pedidos com pagamento a mais" : "pedido com pagamento a mais"}`}
      action={action}
      onOpen={onOpen}
    >
      <ul className="font-semibold text-fg">
        {payments.slice(0, MAX_LISTED).map((p) => (
          <li key={p.paymentID}>
            Pedido #{p.number}: {p.amount === null ? "valor não registrado" : `entrou mais ${brl2(p.amount)}`}, pagamento{" "}
            {p.paymentID}
          </li>
        ))}
        {rest > 0 && <li>e mais {rest}</li>}
      </ul>
      <p className="mt-1">
        O cliente pagou mais de uma vez. Devolva esse pagamento no Mercado Pago, e o aviso sai sozinho. Se resolveu de
        outro jeito, abra o pedido e use “Já resolvi”.
      </p>
    </OrderAlert>
  );
}
