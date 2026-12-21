import type { SyncStatus } from "./api";
import { plural } from "./orderReturn";

/** O que falta na fila Sincronizar: pendentes e com erro. As duas ainda não saíram da Liga. */
export interface SyncOpen {
  pending: number;
  error: number;
}

/** O número do menu: pendentes + com erro. Com erro, o selo fica vermelho. */
export function syncBadge(open: SyncOpen): { count: number; alert: boolean; label: string } {
  const count = open.pending + open.error;
  const parts = [];
  if (open.pending > 0) {
    parts.push(plural(open.pending, "pendente", "pendentes"));
  }
  if (open.error > 0) {
    parts.push(`${open.error} com erro`);
  }
  return { count, alert: open.error > 0, label: parts.join(", ") };
}

/** A aba em que a página abre: "Com erro" quando houver, senão "Pendentes". */
export function syncFirstTab(counts: Record<SyncStatus, number>): SyncStatus {
  return counts.error > 0 ? "error" : "pending";
}

export function countByStatus(tasks: { status: SyncStatus }[]): Record<SyncStatus, number> {
  const counts: Record<SyncStatus, number> = { pending: 0, error: 0, done: 0 };
  for (const t of tasks) {
    counts[t.status] += 1;
  }
  return counts;
}
