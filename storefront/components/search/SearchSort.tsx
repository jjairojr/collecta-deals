"use client";

import { useRouter } from "next/navigation";
import FilterChip from "@/components/ui/FilterChip";
import ScrollRow from "@/components/ui/ScrollRow";
import { trackSortChange } from "@/lib/analytics";
import { SORTS } from "@/lib/sort";

export default function SearchSort({ current }: { current: string }) {
  const router = useRouter();
  const active = SORTS.some((s) => s.id === current) ? current : SORTS[0].id;

  const pick = (id: string) => {
    if (id === active) {
      return;
    }
    trackSortChange(id);
    const params = new URLSearchParams(window.location.search);
    if (id === SORTS[0].id) {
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
