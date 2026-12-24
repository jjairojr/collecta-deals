import SealedGrid from "@/components/SealedGrid";
import { SectionTitle } from "@/components/search/SearchTitle";
import { inStockNow } from "@/lib/gift-search";
import type { Sealed } from "@/lib/types";

const SHOWN = 4;

/**
 * Selados de verdade do catálogo. Não é resultado nem parecido com o termo. Até 24/12 abre com
 * os boosters de presente (lote 279).
 */
export default function InStockNow({ sealed }: { sealed: Sealed[] }) {
  const list = inStockNow(sealed, SHOWN);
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
