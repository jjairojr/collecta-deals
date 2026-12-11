import type { Order, OrderPatch } from "./api";

// O que a pessoa digitou no pedido aberto e ainda não salvou. null: nada digitado, o campo
// mostra o que está gravado.
export interface OrderDraft {
  trackingCode: string | null;
  notes: string | null;
}

type Field = keyof OrderDraft;
type Stored = Pick<Order, Field>;

const fields: Field[] = ["trackingCode", "notes"];

export const emptyDraft: OrderDraft = { trackingCode: null, notes: null };

export function shown(draft: OrderDraft, order: Stored, field: Field): string {
  return draft[field] ?? order[field] ?? "";
}

// afterWrite tira do rascunho só o que foi enviado: gravar a nota não apaga o rastreio
// digitado, nem o contrário.
export function afterWrite(draft: OrderDraft, sent: OrderPatch): OrderDraft {
  return {
    trackingCode: sent.trackingCode === undefined ? draft.trackingCode : null,
    notes: sent.notes === undefined ? draft.notes : null,
  };
}

export function hasUnsaved(draft: OrderDraft, order: Stored): boolean {
  return fields.some((f) => draft[f] !== null && draft[f].trim() !== (order[f] ?? ""));
}
