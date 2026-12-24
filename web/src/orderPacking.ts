import type { Order } from "./api";
import { isPickup, serviceLabel } from "./orderAddress";
import { boxOf, boxUnits } from "./orderReturn";

// O que vai na caixa, na própria lista de "A enviar", sem abrir pedido por pedido (G731).

const posted = (o: Pick<Order, "shipping">) => !isPickup(o) && !o.shipping.joinOrder;

/** Como o pedido sai da loja. O que vai na caixa de outro diz qual é ela. */
const sentBy = (o: Pick<Order, "shipping">) =>
  o.shipping.joinOrder ? `Junto com o #${o.shipping.joinOrder}` : serviceLabel(o);

/**
 * O que vai na caixa, para separar sem abrir o pedido: só o que ainda falta enviar. `phone` é a
 * linha do celular, onde a coluna Frete fica fora da tela.
 */
export function packing(o: Pick<Order, "shipping" | "lines">) {
  const units = `${boxUnits(o)} un.`;
  return {
    units,
    names: o.lines.filter((l) => boxOf(l).count > 0).map((l) => l.name).join(", "),
    service: sentBy(o),
    company: posted(o) ? o.shipping.company : "",
    phone: posted(o) ? `${serviceLabel(o)} · ${units}` : units,
  };
}
