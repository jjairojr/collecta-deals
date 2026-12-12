import { useEffect, useState } from "react";

// Abaixo de sm (640) é o celular do balcão: a mesma quebra do Tailwind.
export const NARROW = "(max-width: 639px)";

export function isNarrow(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(NARROW).matches;
}

// No balcão se procura um item, então o celular abre em Itens. No computador, Compras.
export function firstTab(narrow: boolean): "orders" | "items" {
  return narrow ? "items" : "orders";
}

export function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(isNarrow);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") {
      return;
    }
    const mq = window.matchMedia(NARROW);
    const onChange = () => setNarrow(mq.matches);
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return narrow;
}
