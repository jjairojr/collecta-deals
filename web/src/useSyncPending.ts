import { useCallback, useEffect, useState } from "react";
import { listSyncQueue } from "./api";
import type { SyncOpen } from "./syncCount";

const POLL_MS = 60_000;

/** Pendentes e com erro na fila Sincronizar. As duas ainda estão à venda na Liga. */
export function useSyncPending(): SyncOpen {
  const [open, setOpen] = useState<SyncOpen>({ pending: 0, error: 0 });
  const refresh = useCallback(async () => {
    try {
      const [pending, error] = await Promise.all([listSyncQueue("pending"), listSyncQueue("error")]);
      setOpen({ pending: pending.tasks.length, error: error.tasks.length });
    } catch {
      // sem leitura, o número anterior fica: zerar diria que não há nada pendente
      void 0;
    }
  }, []);
  useEffect(() => {
    refresh();
    const id = window.setInterval(refresh, POLL_MS);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);
  return open;
}
