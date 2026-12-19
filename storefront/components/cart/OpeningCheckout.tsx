"use client";

import { useEffect, type RefObject } from "react";
import { useLinkStatus } from "next/link";

/**
 * Vai dentro do link do checkout (lote 245): do toque até o checkout abrir, cobre o nome do
 * botão com "ABRINDO...", sem mudar o tamanho dele. `opening` diz ao clique que já tem um toque
 * valendo. Se a pessoa voltar ou a troca de página não acontecer, o botão volta ao normal.
 */
export default function OpeningCheckout({ opening }: { opening: RefObject<boolean> }) {
  const { pending } = useLinkStatus();
  useEffect(() => {
    if (!pending) {
      return;
    }
    opening.current = true;
    return () => {
      opening.current = false;
    };
  }, [pending, opening]);

  return (
    <>
      <span role="status" className="sr-only">
        {pending ? "Abrindo o checkout" : ""}
      </span>
      {pending && (
        <span aria-hidden className="absolute inset-0 flex items-center justify-center rounded-[inherit] bg-brand">
          <span className="animate-blink">ABRINDO...</span>
        </span>
      )}
    </>
  );
}
