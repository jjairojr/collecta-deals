"use client";

import { createContext, useContext } from "react";

// G853: o dia da loja (AAAA-MM-DD) vem do servidor, uma vez, pelo layout. Os textos de
// pré-venda que o React desenha no servidor e de novo no navegador leem daqui, e não do
// relógio do aparelho: perto da meia-noite, ou com o relógio do celular errado, o
// navegador calculava outro dia, o texto mudava e o React refazia a página (erro #418).

const StoreDay = createContext<string | null>(null);

export function StoreDayProvider({ today, children }: { today: string; children: React.ReactNode }) {
  return <StoreDay.Provider value={today}>{children}</StoreDay.Provider>;
}

/** O dia da loja como o servidor desenhou a página. */
export function useStoreDay(): string {
  const today = useContext(StoreDay);
  if (today === null) {
    throw new Error("useStoreDay outside StoreDayProvider");
  }
  return today;
}
