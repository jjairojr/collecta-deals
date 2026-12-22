"use client";

import { useEffect, useState } from "react";
import { beforeChristmas, CHRISTMAS_CLOSED_NOTE, CHRISTMAS_PICKUP_NOTE, showChristmasClosed } from "@/lib/christmas";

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

/**
 * G869: mesma ideia para o aviso do correio na caixa Entrega, que vale só até 24/12
 * (beforeChristmas). Página ISR montada em 24/12 perde o aviso no navegador em 25/12.
 */
export function useBeforeChristmas(initial = false): boolean {
  const [show, setShow] = useState(initial);
  useEffect(() => {
    setShow(beforeChristmas());
  }, []);
  return show;
}

export default function ChristmasClosedNote({ initial = false, className = "" }: { initial?: boolean; className?: string }) {
  const show = useChristmasClosed(initial);
  return show ? <span className={`block ${className}`}>{CHRISTMAS_CLOSED_NOTE}</span> : null;
}

/**
 * G835: a retirada no Natal, na mesma frase de "Em Goiânia, retire na loja sem frete." da
 * caixa Entrega. Mesma conta do aviso da descrição: some junto com ele, em 26/12.
 */
export function ChristmasPickupNote({ initial = false }: { initial?: boolean }) {
  const show = useChristmasClosed(initial);
  return show ? (
    <>
      {" "}
      <strong>{CHRISTMAS_PICKUP_NOTE}</strong>
    </>
  ) : null;
}
