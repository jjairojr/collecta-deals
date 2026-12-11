import { savedCart } from "@/lib/cart-add";
import type { CartLine } from "@/lib/types";

const STORAGE_KEY = "collecta.cart.v2";

/**
 * O carrinho guardado no navegador, visto por uma página aberta. Ele é de todas as
 * abas e também da página que o Safari guarda na memória e devolve no voltar: ela
 * volta com o carrinho de antes do pagamento. Por isso a página lembra o último texto
 * que leu ou gravou. Se o guardado é outro, outra página mexeu nele, e vale o guardado.
 */
export function cartStorage() {
  let seen: string | null = null;

  const read = (): string | null => {
    try {
      return localStorage.getItem(STORAGE_KEY);
    } catch {
      return null; // sem armazenamento: vale o que está na tela
    }
  };

  /** O carrinho guardado, se outra página mexeu nele desde a última vez. Nulo se não. */
  const changed = (): CartLine[] | null => {
    const raw = read();
    if (raw === null || raw === seen) {
      return null;
    }
    seen = raw;
    return savedCart(raw);
  };

  /** Grava o carrinho da tela. Se outra página mexeu antes, não grava e devolve o dela. */
  const save = (lines: CartLine[]): CartLine[] | null => {
    const newer = changed();
    if (newer) {
      return newer;
    }
    const raw = JSON.stringify(lines);
    if (raw !== seen) {
      try {
        localStorage.setItem(STORAGE_KEY, raw);
        seen = raw;
      } catch {
        // ignore quota / private-mode failures
      }
    }
    return null;
  };

  return { changed, save };
}
