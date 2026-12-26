import { useCallback, useEffect, useState } from "react";
import { lowReviewsUnseen } from "./api";

const POLL_MS = 60_000;

// Contador do menu: avaliações de 1 a 3 estrelas que o painel ainda não viu (lote 257).
// Só o número no menu: nenhum aviso sai por WhatsApp ou e-mail.
export function useLowReviews(): { count: number; refresh: () => Promise<void> } {
  const [count, setCount] = useState(0);
  const refresh = useCallback(async () => {
    try {
      const r = await lowReviewsUnseen();
      setCount(r.lowUnseen);
    } catch {
      // sem leitura (servidor antigo ou sem token), o número anterior fica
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
  return { count, refresh };
}
