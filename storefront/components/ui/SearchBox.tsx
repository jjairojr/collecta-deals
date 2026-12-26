"use client";

import { useRef, useState } from "react";
import { SEARCH_PATH } from "@/lib/search-path";
import { SEARCH_PLACEHOLDER, typedTerm, useKeepTypedText, useSiteSearch } from "@/lib/use-site-search";

// Busca no corpo da página, com o mesmo destino e a mesma medição da busca do topo.
// Sem JavaScript, o formulário abre a mesma busca sozinho.
// G1181: `initial` preenche a caixa (na 404 de produto, com as palavras do endereço).
export default function SearchBox({ initial }: { initial?: string } = {}) {
  const search = useSiteSearch();
  const [q, setQ] = useState(initial ?? "");
  const field = useRef<HTMLInputElement>(null);
  useKeepTypedText(field, setQ);

  return (
    <form
      action={SEARCH_PATH}
      onSubmit={(e) => {
        e.preventDefault();
        search(typedTerm(e.currentTarget));
      }}
      className="sticker flex w-full max-w-md items-stretch overflow-hidden rounded-[10px] bg-white [--sh:4px]"
    >
      <input
        name="q"
        enterKeyHint="search"
        autoCorrect="off"
        autoCapitalize="none"
        spellCheck={false}
        ref={field}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={SEARCH_PLACEHOLDER}
        aria-label="Buscar no site"
        className="min-w-0 flex-1 bg-transparent px-2.5 py-2.5 text-base text-outline outline-none placeholder:text-faint sm:px-3.5 sm:text-sm"
      />
      <button
        type="submit"
        className="border-l-4 border-outline bg-brand-soft px-3 font-pixel text-[10px] text-outline sm:px-4"
      >
        BUSCAR
      </button>
    </form>
  );
}
