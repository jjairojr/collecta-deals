"use client";

import { useEffect, useRef } from "react";
import { useCart } from "@/lib/cart";
import { stockNotice } from "@/lib/cart-add";
import { heldSKUs } from "@/lib/cart-order";

async function fetchStock(lines: { sku: string; qty: number }[]): Promise<Record<string, number> | null> {
  try {
    const res = await fetch("/api/carrinho/estoque", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lines: lines.map(({ sku, qty }) => ({ sku, qty })) }),
    });
    if (!res.ok) {
      return null;
    }
    return ((await res.json()) as { stock?: Record<string, number> }).stock ?? null;
  } catch {
    return null;
  }
}

/**
 * Confere o estoque do carrinho ao abrir a tela e ao voltar para ela. Quem acabou
 * aparece em `soldOut`; `onCut` recebe o aviso de quantidade que desceu. Se a
 * consulta falhar, nada muda: o pedido ainda confere o estoque no servidor.
 */
export function useStockCheck({ paused = false, onCut }: { paused?: boolean; onCut: (notice: string) => void }): void {
  const { lines, soldOut, cap } = useCart();
  const now = useRef({ lines, soldOut, paused, onCut });
  now.current = { lines, soldOut, paused, onCut };
  const empty = lines.length + soldOut.length === 0;

  useEffect(() => {
    if (empty) {
      return;
    }
    let closed = false;
    let asking = false;
    const check = async () => {
      const asked = now.current;
      if (asking || asked.paused) {
        return;
      }
      asking = true;
      const stock = await fetchStock([...asked.lines, ...asked.soldOut]);
      asking = false;
      if (closed || !stock || now.current.paused) {
        return;
      }
      const mine = new Set(heldSKUs());
      const current = now.current.lines;
      for (const l of current) {
        if (mine.has(l.sku) && stock[l.sku] < l.qty) {
          delete stock[l.sku];
        }
      }
      const cut = stockNotice(current.filter((l) => stock[l.sku] !== 0), stock);
      cap(stock);
      if (cut) {
        now.current.onCut(cut);
      }
    };
    const onShow = () => {
      if (document.visibilityState === "visible") {
        void check();
      }
    };
    void check();
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("pageshow", onShow);
    return () => {
      closed = true;
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("pageshow", onShow);
    };
  }, [empty, cap]);
}
