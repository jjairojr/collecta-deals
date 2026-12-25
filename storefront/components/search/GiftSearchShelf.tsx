import SealedGrid from "@/components/SealedGrid";
import { SectionTitle } from "@/components/search/SearchTitle";
import type { Sealed } from "@/lib/types";

/** G1068: a busca de presente sem resultado mostra a prateleira do guia, com o título dela. */
export default function GiftSearchShelf({ title, list }: { title: string; list: Sealed[] }) {
  return (
    <section className="mt-11">
      <SectionTitle>{title}</SectionTitle>
      <SealedGrid list={list} listId="busca_presente" listName="Busca: presentes de R$ 60 a R$ 125" />
    </section>
  );
}
