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
import { clearJoinOrder } from "@/lib/join-handoff";
import { resetBeginCheckout } from "@/lib/checkout-once";
import { forgetResume } from "@/lib/checkout-resume";
import { paidCartCheck, type PaidNotice } from "@/lib/paid-cart";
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
  /** Adds up to the stock cap and returns how many units really went in. */
  add: (line: Omit<CartLine, "qty">, qty?: number) => number;
  /** COMPRAR AGORA: a linha fica com pelo menos qty, sem somar; devolve quantas unidades entraram. */
  ensure: (line: Omit<CartLine, "qty">, qty?: number) => number;
  setQty: (line: CartLine, qty: number) => void;
  /** Tira a linha e devolve o DESFAZER: ela volta ao mesmo lugar, com a mesma quantidade. */
  remove: (line: CartLine) => () => void;
  clear: () => void;
  /** O pedido foi pago: tira do carrinho só o que foi comprado nele. */
  settle: (orderID: string) => void;
  /** O pedido pago fora desta página que acabou de tirar itens do carrinho (lote 213). */
  paid: PaidNotice | null;
  /** A pessoa leu o aviso e saiu do carrinho. */
  dismissPaid: () => void;
  reprice: (prices: Record<string, { price: number; cardPrice: number }>) => void;
  cap: (stock: Record<string, number>) => void;
}

// What the "added to cart" toast shows and offers on: the last line added.
export interface LastAdded {
  /** The line in the cart (lineKey): the toast reads the quantity from there. */
  key: string;
  /** False when the tap put nothing in: the line was already at its cap. */
  entered: boolean;
  /** Lote 158 (G507): quantas o toque pediu e quantas entraram. Só no ADICIONAR, que soma. */
  asked?: number;
  added: number;
  stock?: number;
  name: string;
  sku: string;
  kind: CartLine["kind"];
  nonce: number;
}

const Ctx = createContext<CartContext | null>(null);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [all, setLines] = useState<CartLine[]>([]);
  const [lastAdded, setLastAdded] = useState<LastAdded | null>(null);
  const [paid, setPaid] = useState<PaidNotice | null>(null);
  const [storage] = useState(cartStorage);
  const hydrated = useRef(false);

  // O carrinho guardado entra ao abrir e sempre que outra página mexeu nele: o pedido
  // pago numa outra aba, ou a página que o Safari devolve da memória no voltar. Na
  // captura, para vir antes de quem confere o estoque (lib/cart-stock.ts).
  useEffect(() => {
    const sync = () => {
      const saved = storage.changed();
      if (saved && (hydrated.current || saved.length > 0)) {
        setLines(saved);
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

  // G906: carrinho vazio apaga o número do "juntar". Vem antes do efeito de baixo, que
  // marca o carrinho como carregado: o 1º desenho, ainda vazio, não conta.
  useEffect(() => {
    if (hydrated.current && all.length === 0) {
      clearJoinOrder();
    }
  }, [all]);

  useEffect(() => {
    if (!hydrated.current) {
      hydrated.current = true;
      return;
    }
    if (all.length === 0) {
      resetBeginCheckout();
      // Lote 293 (a): carrinho vazio apaga o checkout guardado. Só depois de carregar o
      // carrinho guardado, como o begin_checkout: o 1º desenho, ainda vazio, não conta.
      forgetResume();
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

  const put = useCallback((line: Omit<CartLine, "qty">, qty: number, buyNow: boolean) => {
    const before = change((cart) => (buyNow ? atLeastLine : addLine)(cart, line, qty));
    const added = (buyNow ? ensuredUnits : addedUnits)(before, line, qty);
    setLastAdded((prev) => ({
      key: lineKey(line),
      entered: added > 0,
      // COMPRAR AGORA não soma (fica a maior quantidade): lá "entrou 1 de 3" não é falta.
      asked: buyNow ? undefined : qty,
      added,
      stock: line.stock,
      name: line.name,
      sku: line.sku,
      kind: line.kind,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
    return added;
  }, [change]);

  const add = useCallback((line: Omit<CartLine, "qty">, qty = 1) => put(line, qty, false), [put]);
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
    setPaid(null);
    change(() => []);
  }, [change]);

  // Devolve se algum item saiu de verdade, e se sobrou algo. Nulo quando nada saiu.
  const settle = useCallback((orderID: string): { rest: boolean } | null => {
    markRecentPaid(orderID);
    const bought = takeCartOrder(orderID);
    if (bought.length === 0) {
      return null;
    }
    const before = change((prev) => withoutBought(prev, bought));
    resetBeginCheckout();
    return before.some((l) => bought.some((b) => b.sku === l.sku))
      ? { rest: withoutBought(before, bought).length > 0 }
      : null;
  }, [change]);
  const dismissPaid = useCallback(() => setPaid(null), []);

  // Ao abrir a loja e ao voltar para a aba, depois de o carrinho guardado entrar (a leitura
  // dele é na captura): o pedido pago no app do banco tira os itens daqui (lote 213).
  useEffect(() => {
    const ask = paidCartCheck({ isEmpty: () => storage.current().length === 0, settle, onPaid: setPaid });
    const onShow = () => {
      if (document.visibilityState === "visible") {
        void ask(window.location.pathname);
      }
    };
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) {
        onShow();
      }
    };
    onShow();
    window.addEventListener("pageshow", onPageShow);
    document.addEventListener("visibilitychange", onShow);
    return () => {
      window.removeEventListener("pageshow", onPageShow);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [storage, settle]);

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

  const value = useMemo<CartContext>(() => {
    const count = lines.reduce((n, l) => n + l.qty, 0);
    const total = lines.reduce((s, l) => s + l.price * l.qty, 0);
    return { lines, soldOut, count, total, lastAdded, add, ensure, setQty, remove, clear, settle, paid, dismissPaid, reprice, cap };
  }, [lines, soldOut, lastAdded, add, ensure, setQty, remove, clear, settle, paid, dismissPaid, reprice, cap]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCart(): CartContext {
  const ctx = useContext(Ctx);
  if (!ctx) {
    throw new Error("useCart must be used inside <CartProvider>");
  }
  return ctx;
}
