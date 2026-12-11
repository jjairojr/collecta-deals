import { useCallback, useEffect, useRef, useState } from "react";
import { getTrackingSets } from "./api";

export interface Sets {
  sets: string[];
  failed: boolean;
  reload: () => Promise<void>;
}

export function useSets(): Sets {
  const [sets, setSets] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const mounted = useRef(false);

  const reload = useCallback(async () => {
    try {
      const r = await getTrackingSets();
      if (!mounted.current) {
        return;
      }
      if (r.sets.length > 0) {
        setSets(r.sets);
      }
      setFailed(false);
    } catch {
      if (mounted.current) {
        setFailed(true);
      }
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void reload();
    return () => {
      mounted.current = false;
    };
  }, [reload]);

  return { sets, failed, reload };
}
