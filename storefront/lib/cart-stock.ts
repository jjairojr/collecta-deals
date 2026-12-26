"use client";

import { useEffect, useRef } from "react";
import { useCart } from "@/lib/cart";
import { priceChanges, priceNotice, stockNotice } from "@/lib/cart-add";
import { dropOwnShortage } from "@/lib/cart-order";
import { fetchCartNow } from "@/lib/stock-now";

/**
 * Confere o estoque do carrinho ao abrir a tela e ao voltar para ela. Quem acabou
 * aparece em `soldOut`; `onCut` recebe o aviso de quantidade que desceu e, desde a
 * G1230, o do preço que mudou desde a visita anterior (a linha e o total já trocados).
 * Se a consulta falhar, nada muda: o pedido ainda confere estoque e preço no servidor.
 */
export function useStockCheck({ paused = false, onCut }: { paused?: boolean; onCut: (notice: string) => void }): void {
  const { lines, soldOut, cap, reprice } = useCart();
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
      const answer = await fetchCartNow([...asked.lines, ...asked.soldOut]);
      asking = false;
      if (closed || !answer || now.current.paused) {
        return;
      }
      const { stock, prices } = answer;
      const current = now.current.lines;
      dropOwnShortage(current, stock);
      const left = current.filter((l) => stock[l.sku] !== 0);
      const cut = stockNotice(left, stock);
      const changed = priceChanges(left, prices);
      cap(stock);
      if (Object.keys(changed).length > 0) {
        reprice(changed);
      }
      // Com os dois avisos, o de estoque vem primeiro (Designer, G1230).
      const notice = [cut, priceNotice(left, changed)].filter(Boolean).join(" ");
      if (notice) {
        now.current.onCut(notice);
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
  }, [empty, cap, reprice]);
}
