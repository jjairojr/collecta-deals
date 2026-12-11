import { useCallback, useEffect, useRef, useState } from "react";
import { agedAdvice, Doubt, doubtAdvice, formCode, type DoubtKind, type FormCode } from "./formCode";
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

// Look diz onde conferir quando a lista da tela não mostraria o que foi enviado. go leva até lá.
export interface Look {
  text: string;
  go?: () => void;
}

// useFormWrite é a gravação de um formulário em que repetir grava em dobro: venda, item,
// abertura de embalagem, compra e despesa. Tentar de novo com os mesmos dados é seguro.
// Quando pode ter entrado, reread lê a lista de novo antes de a tela mandar conferir; se
// não der para ler, ela marca a lista como velha e os botões que gravam ficam desligados.
// lookFor recebe o que foi enviado (sent) e responde pela lista de agora, com o mês, a busca
// e os filtros dela; null quando ela já mostraria. "Não entrou" só sai depois disso.
export function useFormWrite<T = void>(reread: () => Promise<void>, lookFor?: (sent: T) => Look | null) {
  const { busy, failed, setFailed, write: writeOnce } = useWrite();
  const [code] = useState(() => formCode());
  const [doubt, setDoubt] = useState<DoubtKind | null>(null);
  const contents = useRef(new Map<string, T>());
  const lastSent = useRef<string | null>(null);
  // O que pode ter entrado. Uma recusa que não fala do envio anterior não tira a dúvida dele.
  const [unsure, setUnsure] = useState<T[]>([]);
  const listOld = useStale();

  const write = useCallback(
    (work: (code: FormCode) => Promise<unknown>, sent: T): Promise<boolean> =>
      writeOnce(async () => {
        let last: string | undefined;
        const known: FormCode = {
          ...code,
          send: (content, post) => {
            last = content;
            lastSent.current = content;
            contents.current.set(content, sent);
            return code.send(content, post);
          },
        };
        const settle = () => {
          const { current } = contents;
          setUnsure(code.unsure(last).filter((c) => current.has(c)).map((c) => current.get(c) as T));
        };
        try {
          await work(known);
          setDoubt(null);
          settle();
        } catch (err: unknown) {
          if (err instanceof Doubt) {
            await reread();
          }
          setDoubt(err instanceof Doubt ? err.kind : null);
          settle();
          throw err;
        }
      }),
    [code, reread, writeOnce],
  );
  const release = useCallback(() => {
    code.release();
    setDoubt(null);
    setUnsure([]);
    setFailed(null);
  }, [code, setFailed]);

  // O prazo pode passar com o aviso na tela, e o temporizador para quando o computador dorme.
  const [, recheck] = useState(0);
  useEffect(() => {
    if (doubt === null) {
      return;
    }
    const check = () => recheck((n) => n + 1);
    const timer = setInterval(check, 30_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [doubt]);
  // Com a lista velha o botão está desligado, e quem orienta é o aviso dela.
  const current = doubt !== null && !busy && !listOld;
  const aged = current && lastSent.current !== null && code.aged(lastSent.current);
  const listRead = current && !aged;
  // "lost" não manda conferir nada: tocar de novo não grava outra vez.
  const places = listRead && doubt !== "lost" && lookFor ? unsure.flatMap((sent) => lookFor(sent) ?? []) : [];
  const looks = places.filter((l, i) => places.findIndex((o) => o.text === l.text) === i);
  return {
    busy,
    failed: failed && (aged || listRead) ? `${failed} ${aged ? agedAdvice : doubtAdvice[doubt]}` : failed,
    write,
    inDoubt: unsure.length > 0,
    looks,
    release: listRead && (doubt === "unknown" || doubt === "expired") && looks.length === 0 ? release : undefined,
  };
}
