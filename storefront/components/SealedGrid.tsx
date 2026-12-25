import SealedCard from "@/components/SealedCard";
import TrackViewItemList from "@/components/analytics/TrackViewItemList";
import type { Accessory, Sealed } from "@/lib/types";

export default function SealedGrid({
  list,
  listId = "selado",
  listName = "Produto selado",
  empty = "NENHUM SELADO DISPONIVEL NO MOMENTO",
  priorityCount = 0,
  shortPhoto = false,
}: {
  list: (Sealed | Accessory)[];
  listId?: string;
  listName?: string;
  empty?: string;
  /**
   * Quantos cards do começo carregam a foto com prioridade (G601). Só a lista que abre a
   * página passa 2; grades no meio ou no fim da página (produto, guia) ficam com 0.
   */
  priorityCount?: number;
  /** G742/G743: foto de 148 px abaixo de 640, para o 1º preço caber na 1ª tela. */
  shortPhoto?: boolean;
}) {
  if (list.length === 0) {
    return (
      <p className="font-pixel text-[10px] leading-relaxed text-faint">
        {empty}
      </p>
    );
  }
  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 lg:gap-5">
      <TrackViewItemList items={list} listId={listId} listName={listName} />
      {list.map((s, i) => (
        <SealedCard key={s.slug} item={s} priority={i < priorityCount} shortPhoto={shortPhoto} />
      ))}
    </div>
  );
}
