import SealedGrid from "@/components/SealedGrid";
import { SectionTitle } from "@/components/search/SearchTitle";
import { brlTogether } from "@/lib/format";
import type { Sealed } from "@/lib/types";

/** Lote 279: "até 50 reais" sem resultado mostra os selados em estoque até esse preço. */
export default function UnderPrice({ cap, list }: { cap: number; list: Sealed[] }) {
  return (
    <section className="mt-11">
      <SectionTitle>Em estoque até {brlTogether(Math.round(cap * 100))}</SectionTitle>
      <SealedGrid list={list} listId="busca_ate_preco" listName="Busca: em estoque até o preço" />
    </section>
  );
}
