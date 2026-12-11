import { useCallback, useEffect, useState } from "react";
import { listSyncQueue } from "./api";

const POLL_MS = 60_000;

export function useSyncPending(): number {
  const [count, setCount] = useState(0);
  const refresh = useCallback(async () => {
    try {
      const r = await listSyncQueue("pending");
      setCount(r.tasks.length);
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
  return count;
}
