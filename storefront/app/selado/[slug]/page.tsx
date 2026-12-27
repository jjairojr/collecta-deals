import { notFound, permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import ShippingFacts from "@/components/ui/ShippingFacts";
import Container from "@/components/ui/Container";
import SectionHead from "@/components/ui/SectionHead";
import SealedGrid from "@/components/SealedGrid";
import KindToggle from "@/components/ui/KindToggle";
import FaqSection from "@/components/ui/FaqSection";
import { CategoryIntro } from "@/components/singles/CategoryExtras";
import SealedDetailView from "@/components/product/SealedDetailView";
import { LIST_PRIORITY } from "@/lib/list-priority";
import { MORE_SEALED_ID, sealedNext } from "@/lib/sold-out-next";
import {
  SealedCollectionAbout,
  SealedCollectionLinks,
  SealedContents,
  SealedFormatGuide,
  SealedShelfLinks,
} from "@/components/sealed/SealedExtras";
import SortableSealedGrid from "@/components/sealed/SortableSealedGrid";
import SealedNotice from "@/components/sealed/SealedNotice";
import GuideLinks from "@/components/guide/GuideLinks";
import JsonLd from "@/components/seo/JsonLd";
import { ProductRatingLink, ProductReviewsSection } from "@/components/avaliacoes/ProductReviews";
import { loadProductReviews } from "@/lib/avaliacoes-server";
import { loadCatalog, loadSealedDetail } from "@/lib/catalog";
import { boosterDealFor } from "@/lib/free-shipping";
import { GAME_NAMES } from "@/lib/games";
import { guidesFor } from "@/lib/guides";
import { breadcrumbJsonLd, itemListJsonLd, productOpenGraph, sealedProductJsonLd } from "@/lib/seo";
import { listingPhotoURL } from "@/lib/photo";
import { KEPT_UNTIL_168B } from "@/lib/kept-until-168b";
import { brl } from "@/lib/format";
import {
  collectionItems,
  collectionOf,
  collectionPath,
  setLabelOf,
  liveCollections,
  liveShelves,
  hasCollectionPage,
  noticeOf,
  barTitleOf,
  packOrBoxLink,
  packWords,
} from "@/lib/sealed-guide";
import { productFaq, sealedGeneral } from "@/lib/sealed-faq";
import { SEM_JUROS } from "@/lib/payment";
import { sealedDescription, sealedStock, sealedTitle } from "@/lib/stock-words";
import { beforeChristmas, showChristmasClosed } from "@/lib/christmas";
import { etbName, sealedProductTitle } from "@/lib/titles";

export const revalidate = 60;

// This segment serves both the per-game listings (/selado/pokemon) and the
// product pages (/selado/<slug>), so both go into the static set.
export async function generateStaticParams() {
  const { sealed } = await loadCatalog();
  const gameIDs = [...new Set(sealed.map((s) => s.game))];
  return [...gameIDs, ...sealed.map((s) => s.slug)].map((slug) => ({ slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const gameName = GAME_NAMES[slug];
  if (gameName) {
    const { sealed, live } = await loadCatalog();
    const list = sealed.filter((s) => s.game === slug);
    return {
      title: sealedTitle(gameName, list),
      description: sealedDescription(gameName, list),
      alternates: { canonical: `/selado/${slug}` },
      robots: live ? undefined : { index: false },
    };
  }
  const res = await loadSealedDetail(slug);
  if (!res || "redirect" in res) {
    return { title: "Produto não encontrado" };
  }
  const { item, live } = res;
  return {
    // G1018 R2 e R3: pacotes do "O que vem", jogo sem repetir e teto de 60. G1041: "ETB"
    // no title e na description da Coleção Treinador Avançado. G1198: pacote e caixa do OP18
    // dizem o que são (packWords).
    title: sealedProductTitle(item),
    description: item.soldOut
      ? `${etbName(item.name)} está esgotado na Collecta.${KEPT_UNTIL_168B.has(item.slug) ? ` Último preço ${brl(item.price)}.` : ""} Pergunte pelo WhatsApp se vai voltar ao estoque.`
      : `Comprar ${etbName(item.name)} lacrado na Collecta: ${packWords(item) ?? item.format ?? "produto selado"} de ${item.gameLabel}${item.language ? ` em ${item.language}` : ""}, com lacre original${KEPT_UNTIL_168B.has(item.slug) ? `, por ${brl(item.price)}` : ""}. Retire na loja em Goiânia ou receba em todo o Brasil.`,
    alternates: { canonical: `/selado/${slug}` },
    robots: live ? undefined : { index: false },
    openGraph: productOpenGraph(`/selado/${slug}`, listingPhotoURL(item.slug, item.imageURL)),
  };
}

export default async function SeladoSlugPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const gameName = GAME_NAMES[slug];
  if (gameName) {
    const { sealed, freeShippingMinBRL } = await loadCatalog();
    const list = sealed.filter((s) => s.game === slug);
    return (
      <>
        <JsonLd
          data={breadcrumbJsonLd([
            { name: "Collecta", path: "/" },
            { name: "Selados", path: "/selado" },
            { name: `Selados ${gameName}` },
          ])}
        />
        {list.length > 0 && (
          <JsonLd data={itemListJsonLd(`Selados ${gameName}`, list.map((s) => `/selado/${s.slug}`))} />
        )}
        <Container className="py-9">
          <SectionHead
            title={`Selados ${gameName}`}
            eyebrow="LACRADO E CONFERIDO"
            size="md"
            heading="h1"
          />
          <KindToggle singlesHref={`/singles/${slug}`} />
          <div className="mt-5">
            <SortableSealedGrid
              list={list}
              listId={`selado_${slug}`}
              listName={`${gameName} · Selado`}
              priorityCount={LIST_PRIORITY}
            />
          </div>
          {/* Texto e frete depois da grade (lote 179): o preço do 1º card cabe na 1ª tela.
              mt-2 + o mt-4 do texto = 24 px abaixo da grade. */}
          <div className="mt-2">
            <CategoryIntro>
              {sealedStock(gameName, list) ?? `Nenhum produto selado de ${gameName} em estoque agora`}. Só vendemos com lacre
              original de fábrica, conferido antes do envio. Pix ou cartão em até 6x{SEM_JUROS}, envio para todo o Brasil ou
              retirada na loja em Goiânia.
            </CategoryIntro>
            <ShippingFacts freeShippingMinBRL={freeShippingMinBRL} />
          </div>
          <SealedShelfLinks title={`Selados de ${gameName} por formato e idioma`} shelves={liveShelves(sealed, slug)} />
          <SealedCollectionLinks title={`Coleções de ${gameName}`} collections={liveCollections(sealed, slug)} />
          <SealedFormatGuide title={`Qual selado de ${gameName} comprar?`} list={list} />
          <GuideLinks guides={guidesFor(slug)} title={`Guias de ${gameName}`} />
          <FaqSection items={sealedGeneral(freeShippingMinBRL)} />
        </Container>
      </>
    );
  }
  const res = await loadSealedDetail(slug);
  if (!res) {
    notFound();
  }
  if ("redirect" in res) {
    permanentRedirect(res.redirect);
  }
  const { item, live } = res;
  const [{ sealed, freeShippingMinBRL, freeShippingBooster }, reviews] = await Promise.all([
    loadCatalog(),
    loadProductReviews(item.sku),
  ]);
  const collection = collectionOf(item);
  const siblings = collection ? collectionItems(collection, sealed) : [];
  const others = siblings.filter((s) => s.slug !== item.slug);
  const notice = noticeOf(item);
  // "Leve N boosters" só na página do booster da regra, e só com os campos do servidor.
  const booster = boosterDealFor(freeShippingBooster, sealed);
  const boosterQty = booster?.sku === item.sku ? booster.qty : 0;
  const withPage = collection !== undefined && hasCollectionPage(collection, siblings.length);
  // Lote 247 (G746): o esgotado leva à grade da coleção ou aos selados do jogo.
  const soldOutNext = item.soldOut
    ? sealedNext(item.game, others.length, collection?.short, sealed.some((s) => s.game === item.game))
    : undefined;
  return (
    <>
      {live && <JsonLd data={sealedProductJsonLd(item, freeShippingMinBRL, reviews)} />}
      {live && (
        <JsonLd
          data={breadcrumbJsonLd([
            { name: "Collecta", path: "/" },
            { name: `Selados ${item.gameLabel}`, path: `/selado/${item.game}` },
            ...(collection && withPage ? [{ name: collection.short, path: collectionPath(collection) }] : []),
            { name: item.name },
          ])}
        />
      )}
      <SealedDetailView
        item={item}
        freeShippingMinBRL={freeShippingMinBRL}
        boosterQty={boosterQty}
        notice={notice ? <SealedNotice text={notice} /> : undefined}
        barTitle={barTitleOf(item)}
        setLabel={setLabelOf(item)}
        rating={<ProductRatingLink reviews={reviews} />}
        christmasClosed={showChristmasClosed()}
        christmasMail={beforeChristmas()}
        soldOutNext={soldOutNext}
        otherPack={packOrBoxLink(item, sealed)}
      />
      <Container className="pb-6">
        {collection ? (
          <SealedCollectionAbout collection={collection} item={item} siblings={siblings.length} others={others} />
        ) : (
          <SealedContents item={item} />
        )}
        <ProductReviewsSection reviews={reviews} card={false} className="mt-10" />
        {others.length > 0 && collection && (
          <section id={MORE_SEALED_ID} className="mt-10 scroll-mt-24">
            <SectionHead
              title={`Mais produtos de ${collection.short}`}
              eyebrow="MESMA COLECAO"
              size="md"
              action={withPage ? { label: "VER A COLECAO ›", href: collectionPath(collection) } : undefined}
            />
            <SealedGrid list={others} listId="selado_mesma_colecao" listName={`Mais produtos de ${collection.short}`} />
          </section>
        )}
        <FaqSection items={productFaq(item, collection, freeShippingMinBRL)} schema={live} />
      </Container>
    </>
  );
}
