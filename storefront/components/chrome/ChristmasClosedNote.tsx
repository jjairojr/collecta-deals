"use client";

import { useEffect, useState } from "react";
import {
  beforeChristmas,
  CHRISTMAS_CLOSED_NOTE,
  CHRISTMAS_CLOSED_NOTE_LATE,
  CHRISTMAS_PICKUP_NOTE,
  CHRISTMAS_PICKUP_NOTE_LATE,
  NEW_YEAR_CLOSED_NOTE,
  pickupBeforeChristmas,
  showChristmasClosed,
  showNewYearClosed,
} from "@/lib/christmas";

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

/** G1064: a mesma conta para o aviso de 01/01 (showNewYearClosed), de 26/12 até 01/01. */
export function useNewYearClosed(initial = false): boolean {
  const [show, setShow] = useState(initial);
  useEffect(() => {
    setShow(showNewYearClosed());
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

/**
 * G953: se a retirada antes do Natal ainda vale (até 24/12 às 19h59, hora de Brasília). O servidor
 * passa `initial` (pickupBeforeChristmas na hora em que montou) e o navegador refaz a conta: uma
 * página estática ou ISR montada antes das 20h troca o texto da retirada sozinha.
 */
export function usePickupBeforeChristmas(initial = true): boolean {
  const [open, setOpen] = useState(initial);
  useEffect(() => {
    setOpen(pickupBeforeChristmas());
  }, []);
  return open;
}

export default function ChristmasClosedNote({
  initial = false,
  pickup = true,
  newYear = false,
  className = "",
}: {
  initial?: boolean;
  /** G953: a conta do servidor para a retirada (pickupBeforeChristmas). */
  pickup?: boolean;
  /** G1064: a conta do servidor para o aviso de 01/01 (showNewYearClosed). */
  newYear?: boolean;
  className?: string;
}) {
  const show = useChristmasClosed(initial);
  const open = usePickupBeforeChristmas(pickup);
  const newYearShow = useNewYearClosed(newYear);
  if (show) {
    return <span className={`block ${className}`}>{open ? CHRISTMAS_CLOSED_NOTE : CHRISTMAS_CLOSED_NOTE_LATE}</span>;
  }
  return newYearShow ? <span className={`block ${className}`}>{NEW_YEAR_CLOSED_NOTE}</span> : null;
}

/**
 * G835: a retirada no Natal, na mesma frase de "Em Goiânia, retire na loja sem frete." da
 * caixa Entrega. Mesma conta do aviso da descrição: some junto com ele, em 26/12.
 */
export function ChristmasPickupNote({ initial = false }: { initial?: boolean }) {
  const show = useChristmasClosed(initial);
  const open = usePickupBeforeChristmas();
  return show ? (
    <>
      {" "}
      <strong>{open ? CHRISTMAS_PICKUP_NOTE : CHRISTMAS_PICKUP_NOTE_LATE}</strong>
    </>
  ) : null;
}
