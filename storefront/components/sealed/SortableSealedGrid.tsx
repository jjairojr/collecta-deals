"use client";

import SealedGrid from "@/components/SealedGrid";
import FilterChip from "@/components/ui/FilterChip";
import { FIRST_CARDS } from "@/lib/first-cards";
import { trackSortChange } from "@/lib/analytics";
import { byLowestPrice } from "@/lib/sealed-sort";
import type { Sealed } from "@/lib/types";
import { announceQuery, useUrlQuery } from "@/lib/url-query";

const LOWEST = "menor-preco";

// A ordem fica no endereço (?ordem=menor-preco), como nas cartas avulsas: voltar do
// produto mantém a escolha. Sem ela, a lista sai na ordem que a página mandou.
export default function SortableSealedGrid({
  list,
  listId,
  listName,
}: {
  list: Sealed[];
  listId?: string;
  listName?: string;
}) {
  const lowest = new URLSearchParams(useUrlQuery()).get("ordem") === LOWEST;
  const choose = (next: boolean) => {
    if (next === lowest) {
      return;
    }
    trackSortChange(next ? LOWEST : "relevancia");
    const params = new URLSearchParams(window.location.search);
    if (next) {
      params.set("ordem", LOWEST);
    } else {
      params.delete("ordem");
    }
    const qs = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
    announceQuery();
  };
  return (
    <>
      {list.length > 1 && (
        <div role="group" aria-label="Ordenar" className="mb-4 flex flex-wrap items-center gap-2 max-sm:flex-nowrap max-sm:-mx-5 max-sm:-mt-1.5 max-sm:mb-1.5 max-sm:overflow-x-auto max-sm:px-5 max-sm:py-1.5 max-sm:[scrollbar-width:none]">
          <FilterChip large active={!lowest} onClick={() => choose(false)}>
            <span className="sm:hidden">Relevantes</span>
            <span className="max-sm:hidden">Mais relevantes</span>
          </FilterChip>
          <FilterChip large active={lowest} onClick={() => choose(true)}>
            Menor preço
          </FilterChip>
        </div>
      )}
      {/* A grade é o topo de /selado e de /selado/<jogo> (lote 186). */}
      <SealedGrid list={lowest ? byLowestPrice(list) : list} listId={listId} listName={listName} first={FIRST_CARDS} row />
    </>
  );
}
