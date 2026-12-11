// Itens do último pedido criado neste navegador. Quando ele aparece pago, só eles
// saem do carrinho. Antes, abrir qualquer pedido já pago esvaziava o carrinho
// inteiro, inclusive o de uma compra nova.
import type { CartLine } from "@/lib/types";

const KEY = "collecta.cart-order";

type OrderedLine = Pick<CartLine, "sku" | "qty">;

interface CartOrder {
  id: string;
  lines: OrderedLine[];
}

function read(): CartOrder | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as CartOrder | null;
    return saved && Array.isArray(saved.lines) ? saved : null;
  } catch {
    return null;
  }
}

function write(order: CartOrder | null): void {
  try {
    if (order && order.lines.length > 0) {
      localStorage.setItem(KEY, JSON.stringify(order));
    } else {
      localStorage.removeItem(KEY);
    }
  } catch {
    // sem armazenamento, o carrinho também não fica guardado
  }
}

/** O pedido acabou de ser criado com estes itens do carrinho. */
export function rememberCartOrder(id: string, lines: OrderedLine[]): void {
  write({ id, lines: lines.map(({ sku, qty }) => ({ sku, qty })) });
}

/** O cliente tirou o item (ou todos): o que ele puser depois não é daquele pedido. */
export function forgetCartOrder(sku?: string): void {
  const saved = read();
  if (saved) {
    write(sku === undefined ? null : { ...saved, lines: saved.lines.filter((l) => l.sku !== sku) });
  }
}

/** Os itens do pedido pago, uma vez só. Vazio para pedido antigo ou de outro navegador. */
export function takeCartOrder(id: string): OrderedLine[] {
  const saved = read();
  if (saved?.id !== id) {
    return [];
  }
  write(null);
  return saved.lines;
}

/** O carrinho sem o que foi comprado. O que entrou depois do pedido fica. */
export function withoutBought(cart: CartLine[], bought: OrderedLine[]): CartLine[] {
  const units = new Map(bought.map((l) => [l.sku, l.qty]));
  return cart.map((l) => ({ ...l, qty: l.qty - (units.get(l.sku) ?? 0) })).filter((l) => l.qty > 0);
}
