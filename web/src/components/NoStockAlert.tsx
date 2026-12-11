import { PackageX } from "lucide-react";
import { Button } from "./ui/button";

export default function NoStockAlert({
  count,
  action,
  onOpen,
}: {
  count: number;
  action: string;
  onOpen: () => void;
}) {
  const plural = count > 1;
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border-[3px] border-rose-500 bg-rose-950/40 px-4 py-3"
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-outline bg-rose-500 text-white">
          <PackageX className="h-[18px] w-[18px]" />
        </span>
        <div>
          <div className="font-display text-base font-extrabold text-fg">
            {count} {plural ? "pedidos pagos sem estoque" : "pedido pago sem estoque"}
          </div>
          <p className="text-xs text-rose-200">
            O cliente já pagou e falta item. Reponha ou devolva o dinheiro, e mude o status do pedido.
          </p>
        </div>
      </div>
      <Button variant="primary" size="sm" onClick={onOpen}>
        {action}
      </Button>
    </div>
  );
}
