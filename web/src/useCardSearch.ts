import { useCallback, useEffect, useRef, useState } from "react";
import { getQuote, type QuoteMatch } from "./api";

type Found = { query: string; matches: QuoteMatch[]; fxRate: number };

// Busca de carta enquanto a pessoa digita. Busca que falha e busca que não acha nada
// são respostas diferentes: confundir as duas faz cadastrar à mão carta que existe.
export function useCardSearch(query: string, options: { limit: number; kind?: "sealed"; game?: string; off?: boolean }) {
  const { limit, kind, game, off } = options;
  const [found, setFound] = useState<Found | null>(null);
  const [error, setError] = useState<string | null>(null);
  const text = query.trim();
  const idle = Boolean(off) || text.length < 2;

  // Só a última busca vale: resposta atrasada de um texto que já mudou é descartada.
  const seq = useRef(0);

  const search = useCallback(async () => {
    seq.current += 1;
    const id = seq.current;
    try {
      const r = await getQuote(text, limit, kind, game);
      if (id === seq.current) {
        setFound({ query: text, matches: r.matches ?? [], fxRate: r.fxRate });
        setError(null);
      }
    } catch (err: unknown) {
      if (id === seq.current) {
        setFound(null);
        setError(err instanceof Error ? err.message : "Tente de novo em instantes.");
      }
    }
  }, [text, limit, kind, game]);

  useEffect(() => {
    seq.current += 1;
    setError(null);
    if (idle) {
      setFound(null);
      return;
    }
    const h = window.setTimeout(search, 250);
    return () => window.clearTimeout(h);
  }, [idle, search]);

  return {
    matches: found?.matches ?? [],
    fxRate: found?.fxRate ?? 0,
    nothing: found !== null && found.query === text && found.matches.length === 0,
    error,
    retry: search,
  };
}
