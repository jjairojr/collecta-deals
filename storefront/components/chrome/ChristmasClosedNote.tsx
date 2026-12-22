"use client";

import { useEffect, useState } from "react";
import { beforeChristmas, christmasClosedNote, christmasPickupNote, christmasShippingLine } from "@/lib/christmas";

/**
 * Lote 264 (G828): o servidor passa `initial` (a conta dele na hora em que montou a página) e o
 * navegador refaz a conta com a hora de agora: uma página estática ou ISR montada antes perde ou
 * troca o aviso sozinha. Componente cliente sem `initial` mostra o aviso só depois de montar, sem
 * diferença na hidratação. G918: a conta é pela hora de Brasília, não só pela data, porque a
 * retirada de Natal fecha em 24/12 às 20h.
 */
function useNow<T>(initial: T, now: () => T): T {
  const [value, setValue] = useState(initial);
  useEffect(() => {
    setValue(now());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return value;
}

/** O aviso da loja fechada no Natal agora (christmasClosedNote), ou nada. */
export function useChristmasClosedNote(initial?: string): string | undefined {
  return useNow(initial, () => christmasClosedNote());
}

/**
 * G869: mesma ideia para o aviso do correio na caixa Entrega, que vale só até 24/12
 * (beforeChristmas). Página ISR montada em 24/12 perde o aviso no navegador em 25/12.
 */
export function useBeforeChristmas(initial = false): boolean {
  return useNow(initial, () => beforeChristmas());
}

/** G911/G918: a linha do Natal do carrinho agora (christmasShippingLine), ou nada. */
export function useChristmasShippingLine(initial?: string): string | undefined {
  return useNow(initial, () => christmasShippingLine());
}

export default function ChristmasClosedNote({ initial, className = "" }: { initial?: string; className?: string }) {
  const note = useChristmasClosedNote(initial);
  return note ? <span className={`block ${className}`}>{note}</span> : null;
}

/**
 * G835: a retirada no Natal, na mesma frase de "Em Goiânia, retire na loja sem frete." da
 * caixa Entrega. Mesma conta do aviso da descrição: some junto com ele, em 26/12.
 */
export function ChristmasPickupNote({ initial }: { initial?: string }) {
  const note = useNow(initial, () => christmasPickupNote());
  return note ? (
    <>
      {" "}
      <strong>{note}</strong>
    </>
  ) : null;
}
