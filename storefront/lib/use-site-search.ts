"use client";

import { useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { trackSearch } from "@/lib/analytics";
import { cleanTerm, searchPath } from "@/lib/search-path";
import { isPrivatePath } from "@/lib/private-url";

export const SEARCH_PLACEHOLDER = "Carta, booster ou sleeve";

/** No celular o teclado continuava aberto, por cima dos resultados. Com mouse, o cursor fica onde está. */
function closePhoneKeyboard(): void {
  const field = document.activeElement;
  if (field instanceof HTMLInputElement && window.matchMedia("(pointer: coarse)").matches) {
    field.blur();
  }
}

/** O que a busca do topo e a do corpo da página fazem com o termo. */
export function useSiteSearch(): (term: string) => void {
  const router = useRouter();
  return (raw) => {
    const term = cleanTerm(raw);
    if (term) {
      trackSearch(term);
    }
    closePhoneKeyboard();
    const to = term ? searchPath(term) : "/singles";
    // Da página do pedido ou do complemento, sai carregando a página inteira
    // (ver lib/private-url.ts).
    if (isPrivatePath(window.location.pathname)) {
      window.location.assign(to);
      return;
    }
    router.push(to);
  };
}

// O termo da página de resultado, para a caixa do topo continuar com ele. A caixa
// fica no layout, que não lê o endereço: ler ali tiraria as páginas do cache.
let current = "";
const listeners = new Set<() => void>();

function publish(term: string): void {
  current = term;
  listeners.forEach((l) => l());
}

export function usePublishTerm(term: string): void {
  useEffect(() => {
    publish(term);
    return () => publish("");
  }, [term]);
}

export function useSearchedTerm(): string {
  return useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    () => current,
    () => "",
  );
}
