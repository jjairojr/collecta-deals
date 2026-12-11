import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { isSamePick, readPicks, refreshPrices, togglePick, type PickedCard } from "./pickedCards";

export type { PickedCard };

interface SelectionValue {
  items: PickedCard[];
  count: number;
  has: (card: Pick<PickedCard, "game" | "set" | "number">) => boolean;
  toggle: (card: PickedCard) => void;
  backfill: (cards: PickedCard[]) => void;
  clear: () => void;
}

const SelectionContext = createContext<SelectionValue | null>(null);
const STORAGE_KEY = "opdeals.selection.v1";

function load(): PickedCard[] {
  try {
    return readPicks(localStorage.getItem(STORAGE_KEY));
  } catch {
    return [];
  }
}

function store(items: PickedCard[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore quota / disabled storage
  }
}

export function SelectionProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<PickedCard[]>(load);

  const persist = useCallback((next: PickedCard[]) => {
    setItems(next);
    store(next);
  }, []);

  const has = useCallback<SelectionValue["has"]>((card) => items.some((i) => isSamePick(i, card)), [items]);

  const toggle = useCallback((card: PickedCard) => persist(togglePick(items, card)), [items, persist]);

  // backfill fills in (or refreshes) the current price on already-selected
  // cards as the pages that know their prices render them. This heals entries
  // picked before a price was tracked, without disturbing the selection itself.
  const backfill = useCallback((cards: PickedCard[]) => {
    setItems((prev) => {
      const next = refreshPrices(prev, cards);
      if (next !== prev) {
        store(next);
      }
      return next;
    });
  }, []);

  const clear = useCallback(() => persist([]), [persist]);

  const value = useMemo<SelectionValue>(
    () => ({ items, count: items.length, has, toggle, backfill, clear }),
    [items, has, toggle, backfill, clear],
  );

  return <SelectionContext.Provider value={value}>{children}</SelectionContext.Provider>;
}

export function useSelection(): SelectionValue {
  const ctx = useContext(SelectionContext);
  if (!ctx) {
    throw new Error("useSelection must be used within a SelectionProvider");
  }
  return ctx;
}
