import { useEffect, useState } from "react";
import type { WriteOffReason } from "./api";
import { writeOffLabels } from "./ligasales";

type Exit = { kind: "sale" } | { kind: "writeOff"; reason: WriteOffReason };

// O botão do formulário diz o que vai acontecer: venda ou baixa, e de que tipo.
export function exitButton(exit: Exit, howMany: string): string {
  return exit.kind === "writeOff" ? `Dar baixa (${writeOffLabels[exit.reason]})${howMany}` : `Vender${howMany}`;
}

// Perda e uso próprio não têm para quem; brinde tem quem ganhou.
export function buyerField(exit: Exit): { label: string; placeholder: string } | null {
  if (exit.kind === "sale") {
    return { label: "Comprador", placeholder: "nome do comprador" };
  }
  if (exit.reason === "perda" || exit.reason === "uso") {
    return null;
  }
  if (exit.reason === "brinde") {
    return { label: "Para quem", placeholder: "nome de quem ganhou" };
  }
  return { label: "Comprador", placeholder: "nome do comprador" };
}

export const WRITE_OFF_NOTE = "Sai do estoque sem venda. Não entra como receita.";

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
