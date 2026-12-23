import { savedCart } from "@/lib/cart-add";
import type { CartLine } from "@/lib/types";

const STORAGE_KEY = "collecta.cart.v2";

/**
 * O carrinho de uma página aberta e o que está guardado no navegador. O guardado é de
 * todas as abas e também da página que o Safari guarda na memória e devolve no voltar:
 * ela volta com o carrinho de antes do pagamento. Por isso a página lembra o último texto
 * que leu ou gravou. Se o guardado é outro, outra página mexeu nele, e vale o guardado.
 *
 * Só `change` grava, na hora, o que a pessoa ou a loja mudou nesta página. O que veio de
 * outra aba nunca é gravado de volta: com duas mudanças seguidas, a primeira voltaria por
 * cima da segunda, e as abas ficariam se respondendo.
 */
export function cartStorage() {
  let seen: string | null = null;
  let lines: CartLine[] = [];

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
    lines = savedCart(raw);
    return lines;
  };

  /** Muda o carrinho, a partir do guardado se outra página mexeu nele, e grava. */
  const change = (next: (cart: CartLine[]) => CartLine[]): { before: CartLine[]; after: CartLine[] } => {
    const before = changed() ?? lines;
    lines = next(before);
    const raw = JSON.stringify(lines);
    if (lines !== before && raw !== seen) {
      try {
        localStorage.setItem(STORAGE_KEY, raw);
        seen = raw;
      } catch {
        // ignore quota / private-mode failures
      }
    }
    return { before, after: lines };
  };

  /** O carrinho como esta página o conhece. */
  const current = (): CartLine[] => lines;

  return { changed, change, current };
}
