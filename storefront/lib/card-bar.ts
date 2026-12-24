import type { SingleDetail } from "@/lib/types";

type BarFields = Pick<SingleDetail, "name" | "number" | "grade" | "price" | "cardPrice">;

/** G1036: a partir deste preço (centavos), o "no Pix" não cabe ao lado do botão a 320 px. */
export const BAR_PIX_NOTE_MAX = 1_000_000;

/**
 * O nome sem a nota que ele já traz: "Charizard ex (PSA 10)" e "Charizard ex PSA 10" dão
 * "Charizard ex", e a nota sai todas as vezes. Só a nota inteira sai: "PSA 100" e "(2026 PSA Magazine Promo)" ficam.
 */
function nameWithoutGrade(name: string, grade: string): string {
  const core = grade
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("\\s*");
  const clean = name
    .replace(new RegExp(`(^|\\s)\\(?\\s*${core}\\s*\\)?(?=\\s|$)`, "gi"), " ")
    .replace(/\s+/g, " ")
    .trim();
  return clean || name;
}

/** O título da barra da carta. A nota vem na frente, uma vez só, para não sumir no corte: "PSA 10 · Charizard ex 199". */
export function cardBarTitle(item: BarFields): string {
  const grade = item.grade?.trim();
  if (!grade) {
    return `${item.name} ${item.number}`;
  }
  return `${grade} · ${nameWithoutGrade(item.name, grade)} ${item.number}`;
}

/** "no Pix" ao lado do preço, como no selado. A partir de R$ 10.000 a barra mostra só o preço. */
export function cardBarNote(item: BarFields): string | undefined {
  return item.cardPrice !== undefined && item.price < BAR_PIX_NOTE_MAX ? "no Pix" : undefined;
}
