import { createContext, useContext, useMemo, useRef, useState } from "react";
import { listReader, type ReadState } from "./listReader";

export interface StaleList {
  at: string;
  refresh: () => Promise<void>;
}

// Quem está dentro do Provider sabe que a lista ficou velha depois de uma gravação. O
// Button já se desliga sozinho; botão e campo que gravam por fora dele usam useStale.
export const StaleContext = createContext<StaleList | null>(null);

export function useStale(): boolean {
  return useContext(StaleContext) !== null;
}

// fetch e fallback ficam com o valor da primeira montagem.
export function useListReader<T>(fetch: () => Promise<T>, apply: (value: T) => void, fallback: string) {
  const [state, setState] = useState<ReadState>({ error: null, staleAt: null, loading: true });
  const latest = useRef(apply);
  latest.current = apply;
  const [reader] = useState(() => listReader(fetch, (value) => latest.current(value), setState, fallback));
  const stale = useMemo<StaleList | null>(
    () => (state.staleAt === null ? null : { at: state.staleAt, refresh: reader.load }),
    [state.staleAt, reader],
  );
  return { error: state.error, loading: state.loading, stale, load: reader.load, saved: reader.saved };
}
