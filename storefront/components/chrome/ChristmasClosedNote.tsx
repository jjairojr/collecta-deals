"use client";

import { useEffect, useState } from "react";
import { CHRISTMAS_CLOSED_NOTE, showChristmasClosed } from "@/lib/christmas";

/**
 * Lote 264 (G828): se o aviso do Natal aparece. O servidor passa `initial` (a conta dele na
 * hora em que montou a página) e o navegador refaz a conta com a data de hoje: uma página
 * estática ou ISR montada até 25/12 perde o aviso sozinha a partir de 26/12. Componente
 * cliente sem `initial` mostra o aviso só depois de montar, sem diferença na hidratação.
 */
export function useChristmasClosed(initial = false): boolean {
  const [show, setShow] = useState(initial);
  useEffect(() => {
    setShow(showChristmasClosed());
  }, []);
  return show;
}

export default function ChristmasClosedNote({ initial = false, className = "" }: { initial?: boolean; className?: string }) {
  const show = useChristmasClosed(initial);
  return show ? <span className={`block ${className}`}>{CHRISTMAS_CLOSED_NOTE}</span> : null;
}
