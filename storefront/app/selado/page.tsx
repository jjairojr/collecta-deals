import Link from "next/link";
import type { Metadata } from "next";
import Container from "@/components/ui/Container";
import FaqSection from "@/components/ui/FaqSection";
import SectionHead from "@/components/ui/SectionHead";
import SortableSealedGrid from "@/components/sealed/SortableSealedGrid";
import KindToggle from "@/components/ui/KindToggle";
import { CategoryIntro } from "@/components/singles/CategoryExtras";
import { SealedCollectionLinks, SealedFormatGuide, SealedShelfLinks } from "@/components/sealed/SealedExtras";
import GuideLinks from "@/components/guide/GuideLinks";
import JsonLd from "@/components/seo/JsonLd";
import { loadCatalog } from "@/lib/catalog";
import { gamePixel, GAME_NAMES, inGameOrder, isGameId } from "@/lib/games";
import { GUIDES, guideBySlug, guidePath } from "@/lib/guides";
import { stockCount } from "@/lib/preorder";
import { liveCollections, liveShelves, sealedShortcuts } from "@/lib/sealed-guide";
import { sealedGeneral } from "@/lib/sealed-faq";
import { breadcrumbJsonLd, itemListJsonLd } from "@/lib/seo";

export const revalidate = 60;

export async function generateMetadata(): Promise<Metadata> {
  const { live } = await loadCatalog();
  return {
    title: "Selados de TCG: booster box, ETB e blister de Pokémon e One Piece",
    description:
      "Selados de card games com lacre original: booster box, ETB, blister, boxes de coleção e decks de Pokémon, One Piece e Riftbound. Pix ou cartão, envio para todo o Brasil e loja física em Goiânia.",
    alternates: { canonical: "/selado" },
    robots: live ? undefined : { index: false },
  };
}

export default async function SeladoPage() {
  const catalog = await loadCatalog();
  const sealed = inGameOrder(catalog.sealed);
  const games = [...new Set(sealed.map((s) => s.game))].filter(isGameId);
  const gift = guideBySlug("presente-pokemon");
  const shortcuts: { label: string; href: string }[] = [
    ...(gift ? [{ label: "PRESENTE POKEMON", href: guidePath(gift) }] : []),
    ...sealedShortcuts(sealed),
    ...games.map((g) => ({ label: gamePixel(g, GAME_NAMES[g]), href: `/selado/${g}` })),
  ];
  return (
    <>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "Collecta", path: "/" },
          { name: "Selados" },
        ])}
      />
      {sealed.length > 0 && (
        <JsonLd data={itemListJsonLd("Produtos selados de TCG", sealed.map((s) => `/selado/${s.slug}`))} />
      )}
      <Container className="py-9 max-sm:pt-4">
        <SectionHead
          title="Produtos selados"
          eyebrow="LACRADO E CONFERIDO"
          size="md"
          heading="h1"
          tight
        />
        <KindToggle singlesHref="/singles" />
        {/* No celular o texto vai para depois dos cards, para o preço subir; no código ele segue
            em primeiro, e de 640 px para cima nada muda (lote 236). */}
        <div className="max-sm:flex max-sm:flex-col">
          <div className="max-sm:order-last">
            <CategoryIntro>
              {sealed.length > 0 ? `${stockCount(sealed, "produto selado", "produtos selados")}: ` : "Produtos selados: "}
              booster box, ETB, blister, boxes de coleção e decks de card games com lacre original de fábrica, conferidos
              antes do envio. Pix ou cartão, envio para todo o Brasil ou retirada na loja em Goiânia.
            </CategoryIntro>
          </div>
          {shortcuts.length > 0 && (
            <nav aria-label="Atalhos dos selados" className="flex gap-2 max-sm:-mx-5 max-sm:-mt-1.5 max-sm:mb-1.5 max-sm:overflow-x-auto max-sm:px-5 max-sm:py-1.5 max-sm:[scrollbar-width:none] sm:mb-8 sm:mt-5 sm:flex-wrap sm:gap-3">
              {shortcuts.map((s) => (
                <Link
                  key={s.href}
                  href={s.href}
                  className="arcade-press sticker inline-flex min-h-11 items-center justify-center rounded-[10px] bg-royal text-center font-pixel text-[9px] text-white [--sh:4px] max-sm:shrink-0 max-sm:px-3 sm:px-4 sm:text-[10px]"
                >
                  {s.label}
                </Link>
              ))}
            </nav>
          )}
          <SortableSealedGrid list={sealed} />
        </div>
        <SealedShelfLinks title="Selados por formato e idioma" shelves={liveShelves(sealed)} />
        <SealedCollectionLinks title="Coleções seladas" collections={liveCollections(sealed)} />
        <SealedFormatGuide title="Qual selado comprar?" list={sealed} />
        <GuideLinks guides={GUIDES.filter((g) => g.eyebrow === "GUIA DE SELADOS")} title="Guias de selados" />
        <FaqSection items={sealedGeneral(catalog.freeShippingMinBRL)} />
      </Container>
    </>
  );
}
