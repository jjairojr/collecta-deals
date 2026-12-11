import { createContext, useContext, useMemo, useRef, useState } from "react";
import { listReader, type ReadState } from "./listReader";

export interface StaleList {
  at: string;
  unsure?: boolean;
  refresh: () => Promise<void>;
}

// Quem está dentro do Provider sabe que a lista ficou velha depois de uma gravação. O
// Button já se desliga sozinho; botão e campo que gravam por fora dele usam useStale.
export const StaleContext = createContext<StaleList | null>(null);

export function useStale(): boolean {
  return useContext(StaleContext) !== null;
}

const HOLD: StaleList = { at: "", refresh: async () => {} };

// Do toque até a lista voltar, os botões que gravam ficam desligados, sem aviso nenhum.
export function holdWhile(stale: StaleList | null, working: boolean): StaleList | null {
  return stale ?? (working ? HOLD : null);
}

// rereading: a gravação entrou e a lista nova ainda não chegou nem falhou.
// fetch e fallback ficam com o valor da primeira montagem.
export function useListReader<T>(fetch: () => Promise<T>, apply: (value: T) => void, fallback: string) {
  const [state, setState] = useState<ReadState>({ error: null, staleAt: null, loading: true });
  const latest = useRef(apply);
  latest.current = apply;
  const [rereading, setRereading] = useState(false);
  const [reader] = useState(() => {
    const { load, saved } = listReader(
      fetch,
      (value: T) => latest.current(value),
      (next) => {
        setState(next);
        setRereading(false);
      },
      fallback,
    );
    return {
      load,
      saved: (at: string, unsure?: boolean) => {
        setRereading(true);
        return saved(at, unsure);
      },
    };
  });
  const stale = useMemo<StaleList | null>(
    () => (state.staleAt === null ? null : { at: state.staleAt, unsure: state.unsure, refresh: reader.load }),
    [state.staleAt, state.unsure, reader],
  );
  return { error: state.error, loading: state.loading, stale, rereading, load: reader.load, saved: reader.saved };
}
