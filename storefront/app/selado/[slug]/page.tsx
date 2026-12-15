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
import ProductOgType from "@/components/seo/ProductOgType";
import { loadCatalog, loadSealedDetail } from "@/lib/catalog";
import { boosterDealFor } from "@/lib/free-shipping";
import { GAME_NAMES } from "@/lib/games";
import { guidesFor } from "@/lib/guides";
import { breadcrumbJsonLd, itemListJsonLd, productOpenGraph, sealedProductJsonLd } from "@/lib/seo";
import { listingPhotoURL } from "@/lib/photo";
import { SITE_PACKS, SITE_PAGES, packAsSealed, sitePack, siteSpecs, type SitePack } from "@/lib/site-pages";
import {
  collectionItems,
  collectionOf,
  collectionPath,
  liveCollections,
  liveShelves,
  hasCollectionPage,
  noticeOf,
  barTitleOf,
  boxLineOf,
  sealedPageTitle,
} from "@/lib/sealed-guide";
import { productFaq, sealedGeneral } from "@/lib/sealed-faq";
import { SEM_JUROS } from "@/lib/payment";
import { sealedDescription, sealedStock, sealedTitle } from "@/lib/stock-words";

export const revalidate = 60;

// This segment serves both the per-game listings (/selado/pokemon) and the
// product pages (/selado/<slug>), so both go into the static set.
export async function generateStaticParams() {
  const { sealed } = await loadCatalog();
  const gameIDs = [...new Set(sealed.map((s) => s.game))];
  const packs = SITE_PACKS.filter((p) => sealed.some((s) => s.slug === p.base)).map((p) => p.slug);
  return [...gameIDs, ...sealed.map((s) => s.slug), ...packs].map((slug) => ({ slug }));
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
  const pack = sitePack(slug);
  const res = await loadSealedDetail(pack?.base ?? slug);
  if (!res || "redirect" in res) {
    return { title: "Produto não encontrado" };
  }
  const { item, live } = res;
  // Lote 168b: o kit do site e o produto com página do site usam o nome e a descrição
  // dela (sem preço) e og:type de produto.
  const page = pack ?? SITE_PAGES[item.slug];
  const name = page?.name ?? item.name;
  return {
    title: page ? page.name : sealedPageTitle(item),
    description: item.soldOut
      ? `${name} está esgotado na Collecta. Pergunte pelo WhatsApp se vai voltar ao estoque.`
      : page
        ? page.description
        : `Comprar ${item.name} lacrado na Collecta: ${item.format ?? "produto selado"} de ${item.gameLabel}${item.language ? ` em ${item.language}` : ""}, com lacre original. Retire na loja em Goiânia ou receba em todo o Brasil.`,
    alternates: { canonical: `/selado/${slug}` },
    robots: live ? undefined : { index: false },
    openGraph: productOpenGraph(`/selado/${slug}`, listingPhotoURL(item.slug, item.imageURL), { product: !!page }),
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
        <Container className="py-9 max-sm:pt-4">
          <SectionHead
            title={`Selados ${gameName}`}
            eyebrow="LACRADO E CONFERIDO"
            size="md"
            heading="h1"
            tight
          />
          <KindToggle singlesHref={`/singles/${slug}`} />
          <div className="mt-5 max-sm:mt-3">
            <SortableSealedGrid list={list} listId={`selado_${slug}`} listName={`${gameName} · Selado`} />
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
  const pack = sitePack(slug);
  if (pack) {
    return packPage(pack);
  }
  const res = await loadSealedDetail(slug);
  if (!res) {
    notFound();
  }
  if ("redirect" in res) {
    permanentRedirect(res.redirect);
  }
  const { item, live } = res;
  const page = SITE_PAGES[item.slug];
  const { sealed, freeShippingMinBRL, freeShippingBooster } = await loadCatalog();
  const collection = collectionOf(item);
  const siblings = collection ? collectionItems(collection, sealed) : [];
  const others = siblings.filter((s) => s.slug !== item.slug);
  const notice = noticeOf(item);
  const { line: boxLine, packs } = boxLineOf(item);
  // "Leve N boosters" só na página do booster da regra, e só com os campos do servidor.
  const booster = boosterDealFor(freeShippingBooster, sealed);
  const boosterQty = booster?.sku === item.sku ? booster.qty : 0;
  const withPage = collection !== undefined && hasCollectionPage(collection, siblings.length);
  return (
    <>
      {page && <ProductOgType />}
      {live && <JsonLd data={sealedProductJsonLd(item, freeShippingMinBRL, page)} />}
      {live && (
        <JsonLd
          data={breadcrumbJsonLd([
            { name: "Collecta", path: "/" },
            { name: `Selados ${item.gameLabel}`, path: `/selado/${item.game}` },
            ...(collection && withPage ? [{ name: collection.short, path: collectionPath(collection) }] : []),
            { name: page?.name ?? item.name },
          ])}
        />
      )}
      <SealedDetailView
        item={page ? { ...item, specs: siteSpecs(page, item.specs) } : item}
        freeShippingMinBRL={freeShippingMinBRL}
        boosterQty={boosterQty}
        notice={notice ? <SealedNotice text={notice} /> : undefined}
        barTitle={barTitleOf(item)}
        title={page?.name}
        links={page?.links}
        boxLine={boxLine}
        packs={packs}
      />
      <Container className="pb-6">
        {collection ? (
          <SealedCollectionAbout collection={collection} item={item} siblings={siblings.length} />
        ) : (
          <SealedContents item={item} />
        )}
        {others.length > 0 && collection && (
          <section className="mt-10">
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

// Lote 168b (decisão do CEO de 13/12): a página do kit do site, montada do produto dele.
// Preço, estoque e carrinho saem do produto (SealedDetailView com `pack`); o frete é a
// mesma linha de toda página de produto. Sem o produto no catálogo, a página não existe.
async function packPage(pack: SitePack) {
  const res = await loadSealedDetail(pack.base);
  if (!res || "redirect" in res) {
    notFound();
  }
  const { item, live } = res;
  const { sealed, freeShippingMinBRL } = await loadCatalog();
  const collection = collectionOf(item);
  const siblings = collection ? collectionItems(collection, sealed) : [];
  const kit = packAsSealed(pack, item);
  return (
    <>
      <ProductOgType />
      {/* O nome do booster fica no item só para achar a coleção dele; o JSON-LD usa o do kit. */}
      {live && <JsonLd data={sealedProductJsonLd({ ...kit, name: item.name }, freeShippingMinBRL, pack)} />}
      {live && (
        <JsonLd
          data={breadcrumbJsonLd([
            { name: "Collecta", path: "/" },
            { name: `Selados ${item.gameLabel}`, path: `/selado/${item.game}` },
            { name: pack.name },
          ])}
        />
      )}
      <SealedDetailView
        item={{ ...item, specs: siteSpecs(pack, item.specs) }}
        freeShippingMinBRL={freeShippingMinBRL}
        barTitle={pack.short}
        title={pack.name}
        links={pack.links}
        boxLine={pack.boxLine}
        pack={{ units: pack.units, slug: pack.slug }}
      />
      <Container className="pb-6">
        {collection ? (
          <SealedCollectionAbout collection={collection} item={item} siblings={siblings.length} contents={pack.contents} />
        ) : (
          <SealedContents item={item} contents={pack.contents} />
        )}
        <FaqSection items={productFaq(kit, collection, freeShippingMinBRL, pack.contents)} schema={false} />
      </Container>
    </>
  );
}
