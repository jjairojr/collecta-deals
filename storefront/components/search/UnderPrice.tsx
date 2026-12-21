import SealedGrid from "@/components/SealedGrid";
import { SectionTitle } from "@/components/search/SearchTitle";
import { brlTogether } from "@/lib/format";
import type { Sealed } from "@/lib/types";

/** Lote 279: "até 50 reais" sem resultado mostra os selados em estoque até esse preço, pelo Pix
 * (lote 284, G854: o título diz "no Pix"). */
export default function UnderPrice({ cap, list }: { cap: number; list: Sealed[] }) {
  return (
    <section className="mt-11">
      <SectionTitle>Até {brlTogether(Math.round(cap * 100))} no&nbsp;Pix</SectionTitle>
      <SealedGrid list={list} listId="busca_ate_preco" listName="Busca: em estoque até o preço" />
    </section>
  );
}
