import SealedGrid from "@/components/SealedGrid";
import { SectionTitle } from "@/components/search/SearchTitle";
import { inStockNow } from "@/lib/gift-search";
import type { Sealed } from "@/lib/types";

const SHOWN = 4;

/**
 * Selados de verdade do catálogo. Não é resultado nem parecido com o termo. Até 24/12 abre com
 * os boosters de presente (lote 279).
 */
export default function InStockNow({ sealed, game }: { sealed: Sealed[]; game?: string }) {
  // G1006: numa busca de um jogo, os selados dele vêm antes; se não chegam a 4, a lista de
  // sempre completa. O título fica.
  const today = inStockNow(sealed, SHOWN);
  const lead = game ? inStockNow(sealed.filter((s) => s.game === game), SHOWN) : [];
  const list = [...lead, ...today.filter((s) => !lead.some((l) => l.slug === s.slug))].slice(0, SHOWN);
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
