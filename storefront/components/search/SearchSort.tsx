"use client";

import { useRouter } from "next/navigation";
import FilterChip from "@/components/ui/FilterChip";
import ScrollRow from "@/components/ui/ScrollRow";
import { trackSortChange } from "@/lib/analytics";
import { SORTS } from "@/lib/sort";

// G1359: a busca "booster barato" abre em "Menor preço" (fallback). Aí "Mais relevantes" vai no endereço.
export default function SearchSort({ current, fallback = SORTS[0].id }: { current: string; fallback?: string }) {
  const router = useRouter();
  const active = SORTS.some((s) => s.id === current) ? current : fallback;

  const pick = (id: string) => {
    if (id === active) {
      return;
    }
    trackSortChange(id);
    const params = new URLSearchParams(window.location.search);
    if (id === fallback) {
      params.delete("ordem");
    } else {
      params.set("ordem", id);
    }
    router.replace(`${window.location.pathname}?${params.toString()}`, { scroll: false });
  };

  return (
    <ScrollRow label="Ordenar">
      {SORTS.map((s) => (
        <FilterChip key={s.id} large active={s.id === active} onClick={() => pick(s.id)}>
          {s.label}
        </FilterChip>
      ))}
    </ScrollRow>
  );
}
