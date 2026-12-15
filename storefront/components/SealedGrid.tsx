import SealedCard from "@/components/SealedCard";
import TrackViewItemList from "@/components/analytics/TrackViewItemList";
import { isFirstCard } from "@/lib/first-cards";
import type { Accessory, Sealed } from "@/lib/types";

export default function SealedGrid({
  list,
  listId = "selado",
  listName = "Produto selado",
  empty = "NENHUM SELADO DISPONIVEL NO MOMENTO",
  first = 0,
  row = false,
}: {
  list: (Sealed | Accessory)[];
  listId?: string;
  listName?: string;
  empty?: string;
  /** Lote 186 (G601): quantos cards do começo carregam a foto com prioridade (só a lista do topo da página). */
  first?: number;
  /** No celular, um produto por linha com a foto à esquerda (lotes 236 e 239): as listas de selados e os guias. */
  row?: boolean;
}) {
  if (list.length === 0) {
    return (
      <p className="font-pixel text-[10px] leading-relaxed text-faint">
        {empty}
      </p>
    );
  }
  return (
    <div className={`grid ${row ? "grid-cols-1 gap-3.5 sm:gap-4" : "grid-cols-2 gap-4"} sm:grid-cols-3 lg:grid-cols-4 lg:gap-5`}>
      <TrackViewItemList items={list} listId={listId} listName={listName} />
      {list.map((s, i) => (
        <SealedCard key={s.slug} item={s} priority={isFirstCard(i, first)} row={row} />
      ))}
    </div>
  );
}
