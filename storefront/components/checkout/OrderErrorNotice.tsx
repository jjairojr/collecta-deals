import type { ReactNode } from "react";
import Link from "next/link";
import { MY_ORDERS_PATH, PREVIOUS_ORDER_ACTIVE, orderErrorText } from "@/lib/checkout";

const MY_ORDERS = "Meus pedidos";

// G1086: o aviso de erro ao criar o pedido. No previous_order_active, "Meus pedidos" vira
// link. O anel de foco do link fica escuro, porque o aviso tem fundo rosa e o anel rosa
// some nele (o "!" vence a regra do anel em shared/arcade.css, que fica fora das camadas).
export function orderErrorNotice(error?: string, previousOrder?: unknown): ReactNode {
  const text = orderErrorText(error, previousOrder);
  if (error !== PREVIOUS_ORDER_ACTIVE) {
    return text;
  }
  const at = text.indexOf(MY_ORDERS);
  return (
    <>
      {text.slice(0, at)}
      <Link href={MY_ORDERS_PATH} className="underline underline-offset-2 focus-visible:outline-outline!">
        {MY_ORDERS}
      </Link>
      {text.slice(at + MY_ORDERS.length)}
    </>
  );
}
