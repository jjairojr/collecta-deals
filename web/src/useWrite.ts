import { useCallback, useRef, useState } from "react";

// Uma gravação de cada vez, com o erro guardado para aparecer ao lado do botão.
// A trava é uma ref: o segundo clique chega antes de o botão desligar na tela.
export function useWrite() {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const write = useCallback(async (work: () => Promise<unknown>): Promise<boolean> => {
    if (running.current) {
      return false;
    }
    running.current = true;
    setBusy(true);
    setFailed(null);
    try {
      await work();
      return true;
    } catch (err: unknown) {
      setFailed(err instanceof Error ? err.message : "Não deu para salvar. Atualize a página e confira antes de repetir.");
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);

  return { busy, failed, setFailed, write };
}
