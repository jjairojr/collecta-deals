import type { ReactNode, RefObject } from "react";
import { Truck } from "lucide-react";
import type { Order, OrderPatch } from "../api";
import { recipientOf, serviceLabel } from "../orderAddress";
import { cleanTracking } from "../orderShipping";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

// PostBox é o quadro de postar, logo abaixo do endereço: de quem é o pedido, por qual serviço
// ele vai e o rastreio ficam juntos do botão, para não postar o pedido errado.
export default function PostBox({
  order,
  tracking,
  field,
  busy,
  onType,
  onSend,
  children,
}: {
  order: Order;
  tracking: string;
  field?: RefObject<HTMLInputElement | null>;
  busy: boolean;
  onType: (typed: string) => void;
  onSend: (sent: OrderPatch) => void;
  // O erro de gravar, colado no botão.
  children?: ReactNode;
}) {
  const shipped = order.status === "shipped" || order.status === "delivered";
  const off = busy || !(shipped || order.status === "paid");
  const verb = shipped ? "Postado por " : order.status === "paid" ? "Postar por " : "";
  const { joinOrder, company } = order.shipping;
  return (
    <form
      aria-label={`Postar o #${order.number}`}
      className="space-y-2 rounded-[10px] border-2 border-outline p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!off) {
          const trackingCode = cleanTracking(tracking);
          onSend(shipped ? { trackingCode } : { status: "shipped", trackingCode });
        }
      }}
    >
      <p className="text-sm text-slate-200">
        {joinOrder ? (
          <span className="text-base font-bold text-fg">Junto com o pedido #{joinOrder}</span>
        ) : (
          <>
            {verb}
            <span className="text-base font-bold text-fg">{serviceLabel(order)}</span>
            {company && ` · ${company}`}
          </>
        )}
      </p>
      <label className="block space-y-1 text-sm text-slate-200">
        <span className="block break-words">
          {`Rastreio do #${order.number}, ${recipientOf(order) || order.buyer.name}`}
        </span>
        <Input
          ref={field}
          value={tracking}
          onChange={(e) => onType(e.target.value)}
          placeholder="AA123456789BR"
          autoComplete="off"
          className="font-mono max-md:h-11 max-md:text-base"
          disabled={off}
        />
      </label>
      <Button type="submit" variant="primary" size="sm" className="w-full max-md:h-11" disabled={off}>
        <Truck /> {shipped ? "Atualizar rastreio" : `Marcar #${order.number} enviado`}
      </Button>
      {children}
    </form>
  );
}
