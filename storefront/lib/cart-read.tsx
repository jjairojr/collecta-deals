"use client";

import { createContext, useContext, useEffect, useState } from "react";

const Ctx = createContext(false);

/**
 * Lote 245: diz se o carrinho guardado no navegador já foi lido. Antes disso, carrinho sem
 * item não quer dizer carrinho vazio. Monta junto com o CartProvider (app/layout.tsx), que lê o
 * guardado no mesmo momento: os itens e este aviso chegam à tela no mesmo desenho. Não olha o
 * armazenamento: num navegador que o bloqueia, a espera acaba do mesmo jeito.
 */
export function CartReadProvider({ children }: { children: React.ReactNode }) {
  const [read, setRead] = useState(false);
  useEffect(() => setRead(true), []);
  return <Ctx.Provider value={read}>{children}</Ctx.Provider>;
}

export function useCartRead(): boolean {
  return useContext(Ctx);
}
