"use client";

import { useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore, type RefObject } from "react";
import { trackSearch } from "@/lib/analytics";
import { cleanTerm, searchPath } from "@/lib/search-path";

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
    router.push(term ? searchPath(term) : "/singles");
  };
}

/**
 * O texto que está no campo q do formulário. Vale também o que foi digitado antes de a
 * página carregar: nessa hora o campo já mostra o texto, mas o estado da caixa ainda não.
 */
export function typedTerm(form: Pick<HTMLFormElement, "elements">): string {
  const field = form.elements.namedItem("q");
  return field && "value" in field ? String(field.value) : "";
}

/** Ao carregar, a caixa fica com o texto que já estava no campo, em vez de apagá-lo. */
export function useKeepTypedText(field: RefObject<HTMLInputElement | null>, setQ: (term: string) => void): void {
  useEffect(() => {
    const typed = field.current?.value;
    if (typed) {
      setQ(typed);
    }
    // Só ao carregar: depois disso o campo e o estado andam juntos.
  }, []);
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
