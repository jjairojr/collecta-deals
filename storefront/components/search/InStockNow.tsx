import SealedGrid from "@/components/SealedGrid";
import { SectionTitle } from "@/components/search/SearchTitle";
import type { Sealed } from "@/lib/types";

const SHOWN = 4;

/** Selados de verdade do catálogo. Não é resultado nem parecido com o termo. */
export default function InStockNow({ sealed }: { sealed: Sealed[] }) {
  const ready = sealed.filter((s) => s.qty > 0 && !s.shipsFrom);
  const list = [...ready.filter((s) => s.featured), ...ready.filter((s) => !s.featured)].slice(0, SHOWN);
  if (list.length === 0) {
    return null;
  }
  return (
    <section className="mt-11">
      <SectionTitle>Em estoque agora</SectionTitle>
      <SealedGrid list={list} listId="busca_em_estoque" listName="Busca: em estoque agora" />
    </section>
  );
}
