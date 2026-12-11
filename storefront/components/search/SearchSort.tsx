"use client";

import { useRouter } from "next/navigation";
import FilterChip from "@/components/ui/FilterChip";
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
    <div role="group" aria-label="Ordenar" className="flex flex-wrap gap-2">
      {SORTS.map((s) => (
        <FilterChip key={s.id} active={s.id === active} onClick={() => pick(s.id)}>
          {s.label}
        </FilterChip>
      ))}
    </div>
  );
}
