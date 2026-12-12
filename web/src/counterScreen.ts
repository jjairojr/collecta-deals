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

// stays diz quantas unidades do lote ficam em estoque, no singular com 1.
export function stays(n: number): string {
  return `${n} ${n === 1 ? "fica" : "ficam"} em estoque`;
}

// saleNote é a linha do total na venda. Sem preço, diz o que falta em vez de "—".
export function saleNote(total: string | null, left: number | null): string {
  const head = total === null ? "Falta o preço" : `${total} no total`;
  return left === null ? `${head}.` : `${head} · ${stays(left)}.`;
}

// soldLine é a linha do lote que já saiu, no celular: venda com o valor, baixa com o motivo, e o dia.
// Assim uma venda, uma Perda e um Brinde do mesmo item não ficam iguais antes do Desfazer.
export function soldLine(writeOff: WriteOffReason | undefined, value: string, day: string): string {
  const head = writeOff ? writeOffLabels[writeOff] : `vendido ${value}`;
  return day ? `${head} · ${day}` : head;
}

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
