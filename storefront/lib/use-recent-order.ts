"use client";

import { useEffect, useRef, useState } from "react";
import { useCart } from "@/lib/cart";
import type { OrderStatus } from "@/lib/checkout";
import { RECENT_KEY, boughtFor, recentKind, recentOrders, type RecentKind } from "@/lib/recent-order";

// O Pix leva alguns segundos para confirmar: confere de novo por um minuto.
const AGAIN_MS = 5000;
const AGAIN_LIMIT = 12;

export interface RecentNotice {
  id: string;
  number: number;
  kind: RecentKind;
  /** A etapa em que a pessoa estava quando voltou. */
  step: number;
}

/** Sem resposta, resposta com erro ou estranha: `undefined`, não se sabe. */
async function fetchStatus(id: string): Promise<OrderStatus | "missing" | undefined> {
  try {
    const res = await fetch(`/api/pedido/${id}`, { cache: "no-store" });
    if (res.status === 404) {
      return "missing";
    }
    return res.ok ? ((await res.json()) as { status?: OrderStatus }).status : undefined;
  } catch {
    return undefined;
  }
}

/**
 * O aviso do pedido que este navegador já abriu. Confere ao abrir a tela, ao voltar
 * para ela (também da memória do Safari), quando outra aba abre ou paga um pedido e
 * ao chegar na Revisão. O aviso aparece antes da resposta, e nada espera por ele.
 */
export function useRecentOrder({ step, review, paused }: { step: number; review: boolean; paused: boolean }): RecentNotice | null {
  const { settle } = useCart();
  const [notice, setNotice] = useState<RecentNotice | null>(null);
  const now = useRef({ step, paused });
  now.current = { step, paused };
  const check = useRef<(returned: boolean) => void>(() => {});

  useEffect(() => {
    let turn = 0;
    let timer = 0;
    let gone = "";

    const ask = async (returned: boolean, left: number, only?: string) => {
      window.clearTimeout(timer);
      const mine = ++turn;
      const [saved] = recentOrders();
      if (now.current.paused || (only && saved?.id !== only)) {
        return;
      }
      if (!saved) {
        setNotice(null);
        return;
      }
      const show = (kind: RecentKind | null) =>
        setNotice((prev) => {
          if (!kind) {
            return null;
          }
          const at = returned || prev?.id !== saved.id ? now.current.step : prev.step;
          return { id: saved.id, number: saved.number, kind, step: at };
        });
      if (gone !== saved.id) {
        show(recentKind(saved, undefined));
      }
      const status = await fetchStatus(saved.id);
      if (mine !== turn || now.current.paused) {
        return;
      }
      const kind = recentKind(saved, status);
      gone = kind ? "" : saved.id;
      returned = false;
      show(kind);
      if (boughtFor(status)) {
        settle(saved.id);
      } else if ((status === "pending" || kind === "confirming") && left > 0) {
        timer = window.setTimeout(() => void ask(false, left - 1, saved.id), AGAIN_MS);
      }
    };

    check.current = (returned) => void ask(returned, AGAIN_LIMIT);
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) {
        check.current(true);
      }
    };
    // Trocar de aplicativo no meio de um campo não leva o aviso para outra etapa.
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        check.current(false);
      } else {
        window.clearTimeout(timer);
      }
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === RECENT_KEY) {
        check.current(false);
      }
    };
    check.current(true);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      turn++;
      window.clearTimeout(timer);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [settle]);

  useEffect(() => {
    if (review) {
      check.current(false);
    }
  }, [review]);

  return notice;
}
