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
import { resetBeginCheckout } from "@/lib/checkout-once";
import type { CartLine } from "@/lib/types";

const STORAGE_KEY = "collecta.cart.v2";

// A line is identified by product + seller + condition, so the same card from
// two sellers stays as two lines.
function lineKey(l: Pick<CartLine, "slug" | "seller" | "meta">): string {
  return `${l.slug}|${l.seller}|${l.meta}`;
}

interface CartContext {
  lines: CartLine[];
  count: number;
  total: number;
  lastAdded: LastAdded | null;
  add: (line: Omit<CartLine, "qty">, qty?: number) => void;
  setQty: (line: CartLine, qty: number) => void;
  remove: (line: CartLine) => void;
  clear: () => void;
  reprice: (prices: Record<string, { price: number; cardPrice: number }>) => void;
  cap: (stock: Record<string, number>) => void;
}

// What the "added to cart" toast shows and offers on: the last line added.
export interface LastAdded {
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

  const add = useCallback((line: Omit<CartLine, "qty">, qty = 1) => {
    setLines((prev) => {
      const key = lineKey(line);
      const cap = line.stock ?? Infinity;
      const found = prev.find((l) => lineKey(l) === key);
      if (found) {
        return prev.map((l) =>
          lineKey(l) === key
            ? { ...l, stock: line.stock, qty: Math.min(l.qty + qty, cap) }
            : l,
        );
      }
      return [...prev, { ...line, qty: Math.min(qty, cap) }];
    });
    setLastAdded((prev) => ({
      name: line.name,
      sku: line.sku,
      kind: line.kind,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  }, []);

  const setQty = useCallback((line: CartLine, qty: number) => {
    const key = lineKey(line);
    const capped = Math.min(qty, line.stock ?? Infinity);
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
