import type { SingleDetail } from "@/lib/types";

type BarFields = Pick<SingleDetail, "name" | "number" | "grade" | "price" | "cardPrice">;

/** G1036: a partir deste preço (centavos), o "no Pix" não cabe ao lado do botão a 320 px. */
export const BAR_PIX_NOTE_MAX = 1_000_000;

/** O título da barra da carta. A nota vem na frente, para não sumir no corte: "PSA 10 · Charizard ex 199". */
export function cardBarTitle(item: BarFields): string {
  const card = `${item.name} ${item.number}`;
  return item.grade ? `${item.grade} · ${card}` : card;
}

/** "no Pix" ao lado do preço, como no selado. A partir de R$ 10.000 a barra mostra só o preço. */
export function cardBarNote(item: BarFields): string | undefined {
  return item.cardPrice !== undefined && item.price < BAR_PIX_NOTE_MAX ? "no Pix" : undefined;
}
