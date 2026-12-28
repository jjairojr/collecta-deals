"use client";

import { type ReactNode, useEffect, useState } from "react";
import {
  beforeChristmas,
  CHRISTMAS_CLOSED_NOTE,
  CHRISTMAS_CLOSED_NOTE_LATE,
  CHRISTMAS_PICKUP_NOTE,
  CHRISTMAS_PICKUP_NOTE_LATE,
  newYearClosedNote,
  openEveryDay,
  pickupBeforeChristmas,
  showChristmasClosed,
} from "@/lib/christmas";
import { newYearPickupNote } from "@/lib/new-year";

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
 * G1064: a mesma conta para o aviso do Ano Novo (newYearClosedNote), de 26/12 até 01/01. Guarda o
 * texto: uma página montada até 31/12 e aberta em 01/01 troca "31/12 e 01/01" por "01/01".
 * G1476: `pickup` (a Retirada do checkout) usa newYearPickupNote, que na variante (a) ganha o
 * prazo da retirada. Na (b), o mesmo texto.
 */
export function useNewYearClosed(initial: string | null = null, pickup = false): string | null {
  const [note, setNote] = useState(initial);
  useEffect(() => {
    setNote(pickup ? newYearPickupNote() : newYearClosedNote());
  }, [pickup]);
  return note;
}

/** G1064: se "aberta todos os dias" aparece (openEveryDay). Sai de 26/12 até 01/01. */
export function useOpenEveryDay(initial = true): boolean {
  const [open, setOpen] = useState(initial);
  useEffect(() => {
    setOpen(openEveryDay());
  }, []);
  return open;
}

/** G1064: o pedaço "aberta todos os dias" da frase, só fora da semana do Ano Novo. */
export function OpenEveryDay({ initial = true, children }: { initial?: boolean; children: ReactNode }) {
  return useOpenEveryDay(initial) ? <>{children}</> : null;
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
  newYear = null,
  retirada = false,
  className = "",
}: {
  initial?: boolean;
  /** G953: a conta do servidor para a retirada (pickupBeforeChristmas). */
  pickup?: boolean;
  /** G1064: a conta do servidor para o aviso do Ano Novo (newYearClosedNote). */
  newYear?: string | null;
  /** G1476: na Retirada do checkout (PickupPlace), a nota com o prazo da retirada (newYearPickupNote). */
  retirada?: boolean;
  className?: string;
}) {
  const show = useChristmasClosed(initial);
  const open = usePickupBeforeChristmas(pickup);
  const newYearNote = useNewYearClosed(newYear, retirada);
  if (show) {
    return <span className={`block ${className}`}>{open ? CHRISTMAS_CLOSED_NOTE : CHRISTMAS_CLOSED_NOTE_LATE}</span>;
  }
  return newYearNote ? <span className={`block ${className}`}>{newYearNote}</span> : null;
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
