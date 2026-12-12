import { lineKey } from "@/lib/cart-add";
import type { CartLine } from "@/lib/types";

// DESFAZER do "Tirar": a linha volta ao lugar de onde saiu, com a mesma quantidade.
// Se ela já voltou por outro caminho (outra aba, ADICIONAR), nada muda: não soma.
export function putBack(cart: CartLine[], line: CartLine, at: number): CartLine[] {
  if (cart.some((l) => lineKey(l) === lineKey(line))) {
    return cart;
  }
  const i = Math.min(Math.max(at, 0), cart.length);
  return [...cart.slice(0, i), line, ...cart.slice(i)];
}
