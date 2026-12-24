"use client";

import { useEffect, useRef } from "react";
import { useCart } from "@/lib/cart";
import { stockNotice } from "@/lib/cart-add";
import { dropOwnShortage } from "@/lib/cart-order";
import { fetchStock } from "@/lib/stock-now";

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
      const current = now.current.lines;
      dropOwnShortage(current, stock);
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
    // G1084: o pageshow também dispara no carregamento comum, logo depois da conferência
    // da montagem. Só a volta da memória do navegador (persisted) pede outra conferência.
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        onShow();
      }
    };
    void check();
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      closed = true;
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [empty, cap]);
}
