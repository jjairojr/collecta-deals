import { useCallback, useRef, useState } from "react";
import { formCode, type FormCode } from "./formCode";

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

// useFormWrite é a gravação de um formulário em que repetir grava em dobro: venda, item,
// abertura de embalagem, compra e despesa. Tentar de novo com os mesmos dados é seguro.
export function useFormWrite() {
  const { busy, failed, setFailed, write: writeOnce } = useWrite();
  const [code] = useState(() => formCode());
  const [unknown, setUnknown] = useState(false);

  const write = useCallback(
    async (work: (code: FormCode) => Promise<unknown>): Promise<boolean> => {
      const saved = await writeOnce(() => work(code));
      setUnknown(!saved && code.unknown());
      return saved;
    },
    [code, writeOnce],
  );
  // A pessoa conferiu a lista e não entrou: o próximo toque é uma gravação nova.
  const release = useCallback(() => {
    code.release();
    setUnknown(false);
    setFailed(null);
  }, [code, setFailed]);

  return { busy, failed, write, release: unknown && !busy ? release : undefined };
}
