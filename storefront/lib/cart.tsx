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
import { addLine, addedUnits, lineCap, lineKey } from "@/lib/cart-add";
import { resetBeginCheckout } from "@/lib/checkout-once";
import type { CartLine } from "@/lib/types";

const STORAGE_KEY = "collecta.cart.v2";

interface CartContext {
  lines: CartLine[];
  count: number;
  total: number;
  lastAdded: LastAdded | null;
  /** Adds up to the stock cap and returns how many units really went in. */
  add: (line: Omit<CartLine, "qty">, qty?: number) => number;
  setQty: (line: CartLine, qty: number) => void;
  remove: (line: CartLine) => void;
  clear: () => void;
  reprice: (prices: Record<string, { price: number; cardPrice: number }>) => void;
  cap: (stock: Record<string, number>) => void;
}

// What the "added to cart" toast shows and offers on: the last line added.
export interface LastAdded {
  /** The line in the cart (lineKey): the toast reads the quantity from there. */
  key: string;
  /** False when the tap put nothing in: the line was already at its cap. */
  entered: boolean;
  stock?: number;
  name: string;
  sku: string;
  kind: CartLine["kind"];
  nonce: number;
}

const Ctx = createContext<CartContext | null>(null);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [lines, setLines] = useState<CartLine[]>([]);
  const [lastAdded, setLastAdded] = useState<LastAdded | null>(null);
  const hydrated = useRef(false);
  // The cart as of the last tap: two taps before a render must not both see the
  // old one. Only answers how much an add grew; the cart itself is `lines`.
  const live = useRef<CartLine[]>([]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        setLines(JSON.parse(raw) as CartLine[]);
      }
    } catch {
      // ignore corrupt storage
    }
  }, []);

  useEffect(() => {
    if (!hydrated.current) {
      hydrated.current = true;
      return;
    }
    if (lines.length === 0) {
      resetBeginCheckout();
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(lines));
    } catch {
      // ignore quota / private-mode failures
    }
  }, [lines]);

  useEffect(() => {
    live.current = lines;
  }, [lines]);

  const add = useCallback((line: Omit<CartLine, "qty">, qty = 1) => {
    const added = addedUnits(live.current, line, qty);
    live.current = addLine(live.current, line, qty);
    setLines((prev) => addLine(prev, line, qty));
    setLastAdded((prev) => ({
      key: lineKey(line),
      entered: added > 0,
      stock: line.stock,
      name: line.name,
      sku: line.sku,
      kind: line.kind,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
    return added;
  }, []);

  const setQty = useCallback((line: CartLine, qty: number) => {
    const key = lineKey(line);
    const capped = Math.min(qty, lineCap(line.stock));
    setLines((prev) =>
      capped <= 0
        ? prev.filter((l) => lineKey(l) !== key)
        : prev.map((l) => (lineKey(l) === key ? { ...l, qty: capped } : l)),
    );
  }, []);

  const remove = useCallback((line: CartLine) => {
    const key = lineKey(line);
    setLines((prev) => prev.filter((l) => lineKey(l) !== key));
  }, []);

  const clear = useCallback(() => setLines([]), []);

  const reprice = useCallback((prices: Record<string, { price: number; cardPrice: number }>) => {
    setLines((prev) =>
      prev.map((l) => {
        const next = prices[l.sku];
        if (!next) {
          return l;
        }
        return { ...l, price: next.price, cardPrice: next.cardPrice !== next.price ? next.cardPrice : undefined };
      }),
    );
  }, []);

  const cap = useCallback((stock: Record<string, number>) => {
    setLines((prev) =>
      prev
        .map((l) =>
          l.sku in stock
            ? { ...l, stock: stock[l.sku], qty: Math.min(l.qty, stock[l.sku]) }
            : l,
        )
        .filter((l) => l.qty > 0),
    );
  }, []);

  const value = useMemo<CartContext>(() => {
    const count = lines.reduce((n, l) => n + l.qty, 0);
    const total = lines.reduce((s, l) => s + l.price * l.qty, 0);
    return { lines, count, total, lastAdded, add, setQty, remove, clear, reprice, cap };
  }, [lines, lastAdded, add, setQty, remove, clear, reprice, cap]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCart(): CartContext {
  const ctx = useContext(Ctx);
  if (!ctx) {
    throw new Error("useCart must be used inside <CartProvider>");
  }
  return ctx;
}
