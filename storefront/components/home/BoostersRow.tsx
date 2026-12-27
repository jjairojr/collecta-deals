import TrackViewItemList from "@/components/analytics/TrackViewItemList";
import SealedCard from "@/components/SealedCard";
import Container from "@/components/ui/Container";
import SectionHead from "@/components/ui/SectionHead";
import { BOOSTERS_ROW_HREF, BOOSTERS_ROW_MIN } from "@/lib/boosters-row";
import type { Sealed } from "@/lib/types";

// G1361 (Designer): a 1ª seção da home até 10/01. O mesmo bloco do "Selados Pokémon", com py-6
// para o 1º preço caber na 1ª tela a 360. A grade esconde os cards a mais só na tela (2 a 360,
// 3 até 1023): o HTML tem os 4 e o leitor de tela lê os 4. As 2 primeiras fotos são da 1ª tela.
export default function BoostersRow({ items }: { items: Sealed[] }) {
  if (items.length < BOOSTERS_ROW_MIN) {
    return null;
  }
  return (
    <Container className="py-6">
      <SectionHead
        title="Boosters avulsos"
        eyebrow="1 PACOTE · DO MENOR PREÇO"
        action={{ label: "VER TODOS ›", href: BOOSTERS_ROW_HREF }}
      />
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 lg:gap-5 max-sm:[&>a:nth-of-type(n+3)]:hidden max-lg:[&>a:nth-of-type(n+4)]:hidden">
        <TrackViewItemList items={items} listId="home_boosters_avulsos" listName="Home · Boosters avulsos" />
        {items.map((s, i) => (
          <SealedCard key={s.slug} item={s} priority={i < 2} />
        ))}
      </div>
    </Container>
  );
}
