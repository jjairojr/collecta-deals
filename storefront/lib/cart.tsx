"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { addLine, addedUnits, atLeastLine, capLines, ensuredUnits, isSoldOut, lineCap, lineKey } from "@/lib/cart-add";
import { forgetCartOrder, takeCartOrder, withoutBought } from "@/lib/cart-order";
import { cartStorage } from "@/lib/cart-storage";
import { putBack } from "@/lib/cart-undo";
import { resetBeginCheckout } from "@/lib/checkout-once";
import { markRecentPaid } from "@/lib/recent-order";
import type { CartLine } from "@/lib/types";

interface CartContext {
  /** O que dá para comprar. Total, frete, pedido e medição saem só daqui. */
  lines: CartLine[];
  /** O que esgotou dentro do carrinho: aparece para o cliente tirar. */
  soldOut: CartLine[];
  count: number;
  total: number;
  lastAdded: LastAdded | null;
  /** Adds up to the stock cap and returns how many units really went in. `pack`: só múltiplos de N (Kit 6). */
  add: (line: Omit<CartLine, "qty">, qty?: number, pack?: number) => number;
  /** Diz de onde vem o próximo `add` ou `ensure`: o aviso aparece perto dali (lote 55). Sem isso, no pé da tela. */
  toastNear: (spot: ToastSpot) => void;
  /** COMPRAR AGORA: a linha fica com pelo menos qty, sem somar; devolve quantas unidades entraram. */
  ensure: (line: Omit<CartLine, "qty">, qty?: number) => number;
  setQty: (line: CartLine, qty: number) => void;
  /** Tira a linha e devolve o DESFAZER: ela volta ao mesmo lugar, com a mesma quantidade. */
  remove: (line: CartLine) => () => void;
  clear: () => void;
  /** O pedido foi pago: tira do carrinho só o que foi comprado nele. */
  settle: (orderID: string) => void;
  reprice: (prices: Record<string, { price: number; cardPrice: number }>) => void;
  cap: (stock: Record<string, number>) => void;
}

// What the "added to cart" toast shows and offers on: the last line added.
export interface LastAdded {
  /** The line in the cart (lineKey): the toast reads the quantity from there. */
  key: string;
  /** False when the tap put nothing in: the line was already at its cap. */
  entered: boolean;
  /** O toque pedia kits inteiros (Kit 6): o aviso do limite é outro. */
  wholePacks: boolean;
  stock?: number;
  name: string;
  sku: string;
  kind: CartLine["kind"];
  nonce: number;
  /** De onde veio o toque. Sem ele, o aviso fica no pé da tela. */
  spot?: ToastSpot;
}

/** O lugar do toque, para o aviso do carrinho não cobrir os botões de compra (lote 55). */
export type ToastSpot =
  /** Cartão de uma lista de cartas: em cima das fotos. */
  | { where: "photos"; button: HTMLElement | null }
  /** Página da carta: embaixo do último botão de compra, ou em cima do primeiro. */
  | { where: "buttons"; first: HTMLElement | null; last: HTMLElement | null }
  /** Página de produto: no alto, sem cobrir do preço (`first`) ao COMPRAR AGORA (`last`), e nunca o ADICIONAR (`button`). */
  | { where: "top"; first: HTMLElement | null; button: HTMLElement | null; last: HTMLElement | null };

const Ctx = createContext<CartContext | null>(null);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [all, setLines] = useState<CartLine[]>([]);
  const [lastAdded, setLastAdded] = useState<LastAdded | null>(null);
  const [storage] = useState(cartStorage);
  const hydrated = useRef(false);
  const taps = useRef(0);
  const spot = useRef<ToastSpot | undefined>(undefined);

  // O carrinho guardado entra ao abrir e sempre que outra página mexeu nele: o pedido
  // pago numa outra aba, ou a página que o Safari devolve da memória no voltar. Na
  // captura, para vir antes de quem confere o estoque (lib/cart-stock.ts).
  useEffect(() => {
    const sync = () => {
      const saved = storage.changed();
      if (saved && (hydrated.current || saved.length > 0)) {
        setLines(saved);
        // O aviso é do toque nesta página: com o carrinho de outra, ele fecha, e não muda sozinho.
        setLastAdded(null);
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        sync();
      }
    };
    sync();
    window.addEventListener("pageshow", sync, true);
    window.addEventListener("storage", sync);
    document.addEventListener("visibilitychange", onVisible, true);
    return () => {
      window.removeEventListener("pageshow", sync, true);
      window.removeEventListener("storage", sync);
      document.removeEventListener("visibilitychange", onVisible, true);
    };
  }, [storage]);

  useEffect(() => {
    if (!hydrated.current) {
      hydrated.current = true;
      return;
    }
    if (all.length === 0) {
      resetBeginCheckout();
    }
  }, [all]);

  // Toda mudança parte do carrinho guardado e é gravada na hora, antes do desenho: dois
  // toques seguidos não partem do mesmo carrinho. Devolve o carrinho de antes dela.
  const change = useCallback(
    (next: (cart: CartLine[]) => CartLine[]) => {
      const { before, after } = storage.change(next);
      setLines(after);
      return before;
    },
    [storage],
  );

  const put = useCallback((line: Omit<CartLine, "qty">, qty: number, buyNow: boolean, pack = 1) => {
    const before = change((cart) => (buyNow ? atLeastLine(cart, line, qty) : addLine(cart, line, qty, pack)));
    const added = buyNow ? ensuredUnits(before, line, qty) : addedUnits(before, line, qty, pack);
    taps.current += 1;
    setLastAdded({
      key: lineKey(line),
      entered: added > 0,
      wholePacks: pack > 1,
      stock: line.stock,
      name: line.name,
      sku: line.sku,
      kind: line.kind,
      nonce: taps.current,
      spot: spot.current,
    });
    spot.current = undefined;
    return added;
  }, [change]);

  const add = useCallback((line: Omit<CartLine, "qty">, qty = 1, pack = 1) => put(line, qty, false, pack), [put]);
  const toastNear = useCallback((next: ToastSpot) => {
    spot.current = next;
  }, []);
  const ensure = useCallback((line: Omit<CartLine, "qty">, qty = 1) => put(line, qty, true), [put]);

  const setQty = useCallback((line: CartLine, qty: number) => {
    const key = lineKey(line);
    const capped = Math.min(qty, lineCap(line.stock));
    if (capped <= 0) {
      forgetCartOrder(line.sku);
    }
    change((prev) =>
      capped <= 0
        ? prev.filter((l) => lineKey(l) !== key)
        : prev.map((l) => (lineKey(l) === key ? { ...l, qty: capped } : l)),
    );
  }, [change]);

  const remove = useCallback((line: CartLine) => {
    const key = lineKey(line);
    forgetCartOrder(line.sku);
    const before = change((prev) => prev.filter((l) => lineKey(l) !== key));
    const at = before.findIndex((l) => lineKey(l) === key);
    return () => {
      if (at >= 0) {
        change((prev) => putBack(prev, before[at], at));
      }
    };
  }, [change]);

  const clear = useCallback(() => {
    forgetCartOrder();
    change(() => []);
  }, [change]);

  const settle = useCallback((orderID: string) => {
    markRecentPaid(orderID);
    const bought = takeCartOrder(orderID);
    if (bought.length > 0) {
      change((prev) => withoutBought(prev, bought));
      resetBeginCheckout();
    }
  }, [change]);

  const reprice = useCallback((prices: Record<string, { price: number; cardPrice: number }>) => {
    change((prev) =>
      prev.map((l) => {
        const next = prices[l.sku];
        if (!next) {
          return l;
        }
        return { ...l, price: next.price, cardPrice: next.cardPrice !== next.price ? next.cardPrice : undefined };
      }),
    );
  }, [change]);

  const cap = useCallback((stock: Record<string, number>) => {
    change((prev) => capLines(prev, stock));
  }, [change]);

  const { lines, soldOut } = useMemo(
    () => ({ lines: all.filter((l) => !isSoldOut(l)), soldOut: all.filter(isSoldOut) }),
    [all],
  );

  const cart = useMemo<Omit<CartContext, "toastNear">>(() => {
    const count = lines.reduce((n, l) => n + l.qty, 0);
    const total = lines.reduce((s, l) => s + l.price * l.qty, 0);
    return { lines, soldOut, count, total, lastAdded, add, ensure, setQty, remove, clear, settle, reprice, cap };
  }, [lines, soldOut, lastAdded, add, ensure, setQty, remove, clear, settle, reprice, cap]);

  const value = useMemo<CartContext>(() => ({ ...cart, toastNear }), [cart, toastNear]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCart(): CartContext {
  const ctx = useContext(Ctx);
  if (!ctx) {
    throw new Error("useCart must be used inside <CartProvider>");
  }
  return ctx;
}
