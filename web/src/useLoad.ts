import { useCallback, useEffect, useRef, useState } from "react";

type Fetcher<T> = () => Promise<T>;

// Uma leitura da tela. Só a última pedida vale. Se repetir a mesma leitura falha, o
// dado anterior fica; se falha uma leitura diferente (outra coleção, outra busca),
// o dado some, porque seria de outra coisa. fetcher null: ainda não há o que ler.
export function useLoad<T>(fetcher: Fetcher<T> | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  const loaded = useRef<Fetcher<T> | null>(null);

  const load = useCallback(async () => {
    seq.current += 1;
    const id = seq.current;
    if (!fetcher) {
      return;
    }
    setLoading(true);
    try {
      const next = await fetcher();
      if (id === seq.current) {
        loaded.current = fetcher;
        setData(next);
        setError(null);
      }
    } catch (err: unknown) {
      if (id === seq.current) {
        if (loaded.current !== fetcher) {
          setData(null);
        }
        setError(err instanceof Error ? err.message : "Tente de novo em instantes.");
      }
    } finally {
      if (id === seq.current) {
        setLoading(false);
      }
    }
  }, [fetcher]);

  useEffect(() => {
    void load();
  }, [load]);

  return { data, error, loading, load };
}
