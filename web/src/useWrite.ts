import { useCallback, useRef, useState } from "react";
import { Doubt, doubtAdvice, formCode, type DoubtKind, type FormCode } from "./formCode";
import { useStale } from "./staleList";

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
// Quando pode ter entrado, reread lê a lista de novo antes de a tela mandar conferir; se
// não der para ler, ela marca a lista como velha e os botões que gravam ficam desligados.
export function useFormWrite(reread: () => Promise<void>) {
  const { busy, failed, setFailed, write: writeOnce } = useWrite();
  const [code] = useState(() => formCode());
  const [doubt, setDoubt] = useState<DoubtKind | null>(null);
  const listOld = useStale();

  const write = useCallback(
    (work: (code: FormCode) => Promise<unknown>): Promise<boolean> =>
      writeOnce(async () => {
        try {
          await work(code);
          setDoubt(null);
        } catch (err: unknown) {
          if (err instanceof Doubt) {
            await reread();
          }
          setDoubt(err instanceof Doubt ? err.kind : null);
          throw err;
        }
      }),
    [code, reread, writeOnce],
  );
  const release = useCallback(() => {
    code.release();
    setDoubt(null);
    setFailed(null);
  }, [code, setFailed]);

  const listRead = doubt !== null && !busy && !listOld;
  return {
    busy,
    failed: failed && listRead ? `${failed} ${doubtAdvice[doubt]}` : failed,
    write,
    inDoubt: doubt !== null,
    release: listRead && doubt === "unknown" ? release : undefined,
  };
}
