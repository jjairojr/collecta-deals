"use client";

import SealedGrid from "@/components/SealedGrid";
import FilterChip from "@/components/ui/FilterChip";
import { trackSortChange } from "@/lib/analytics";
import { byLowestPrice, byRelevance } from "@/lib/sealed-sort";
import type { Sealed } from "@/lib/types";
import { announceQuery, useUrlQuery } from "@/lib/url-query";

const LOWEST = "menor-preco";

// A ordem fica no endereço (?ordem=menor-preco), como nas cartas avulsas: voltar do
// produto mantém a escolha. Sem ela, "Mais relevantes" (lote 271): destaque, promoção,
// o resto na ordem que a página mandou. "Menor preço" parte da lista da página, como antes.
export default function SortableSealedGrid({
  list,
  listId,
  listName,
  priorityCount = 0,
}: {
  list: Sealed[];
  listId?: string;
  listName?: string;
  priorityCount?: number;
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
        <div role="group" aria-label="Ordenar" className="mb-4 flex flex-wrap items-center gap-2">
          <FilterChip large active={!lowest} onClick={() => choose(false)}>
            Mais relevantes
          </FilterChip>
          <FilterChip large active={lowest} onClick={() => choose(true)}>
            Menor preço
          </FilterChip>
        </div>
      )}
      <SealedGrid list={lowest ? byLowestPrice(list) : byRelevance(list)} listId={listId} listName={listName} priorityCount={priorityCount} />
    </>
  );
}
