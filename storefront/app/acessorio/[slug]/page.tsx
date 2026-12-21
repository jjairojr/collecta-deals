import { notFound, permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import SealedDetailView from "@/components/product/SealedDetailView";
import JsonLd from "@/components/seo/JsonLd";
import { ProductRatingLink, ProductReviewsSection } from "@/components/avaliacoes/ProductReviews";
import Container from "@/components/ui/Container";
import SectionHead from "@/components/ui/SectionHead";
import SealedGrid from "@/components/SealedGrid";
import { ACCESSORY_CATEGORIES } from "@/lib/accessory-guide";
import { loadProductReviews } from "@/lib/avaliacoes-server";
import { loadAccessoryDetail, loadCatalog } from "@/lib/catalog";
import { accessoryProductJsonLd, breadcrumbJsonLd, productOpenGraph } from "@/lib/seo";
import { beforeChristmas, showChristmasClosed } from "@/lib/christmas";
import type { Accessory } from "@/lib/types";

export const revalidate = 60;

export async function generateStaticParams() {
  const { accessories } = await loadCatalog();
  return accessories.map((a) => ({ slug: a.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const res = await loadAccessoryDetail(slug);
  if (!res || "redirect" in res) {
    return { title: "Produto não encontrado" };
  }
  const { item, live } = res;
  return {
    title: `${item.name} · Acessórios`,
    description: item.soldOut
      ? `${item.name} está esgotado na Collecta. Pergunte pelo WhatsApp se vai voltar ao estoque.`
      : `${item.name}, acessório para TCG, produto novo. Serve para qualquer jogo. Retire na loja da Collecta em Goiânia ou receba em todo o Brasil.`,
    alternates: { canonical: `/acessorio/${slug}` },
    robots: live ? undefined : { index: false },
    openGraph: productOpenGraph(`/acessorio/${slug}`, item.imageURL),
  };
}

/**
 * G866: a página do acessório terminava sem saída. Até 4 outros com estoque, primeiro os da mesma
 * categoria (a primeira de ACCESSORY_CATEGORIES que bate no nome), depois os outros na ordem do catálogo.
 */
function moreAccessories(item: { slug: string; name: string }, accessories: Accessory[]): Accessory[] {
  const others = accessories.filter((a) => a.slug !== item.slug && !a.soldOut);
  const category = ACCESSORY_CATEGORIES.find((c) => c.match.test(item.name));
  const same = category ? others.filter((a) => category.match.test(a.name)) : [];
  return [...same, ...others.filter((a) => !same.includes(a))].slice(0, 4);
}

export default async function AcessorioSlugPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const res = await loadAccessoryDetail(slug);
  if (!res) {
    notFound();
  }
  if ("redirect" in res) {
    permanentRedirect(res.redirect);
  }
  const { item, live } = res;
  const [{ freeShippingMinBRL, accessories }, reviews] = await Promise.all([loadCatalog(), loadProductReviews(item.sku)]);
  const others = moreAccessories(item, accessories);
  return (
    <>
      {live && <JsonLd data={accessoryProductJsonLd(item, freeShippingMinBRL, reviews)} />}
      {live && (
        <JsonLd
          data={breadcrumbJsonLd([
            { name: "Collecta", path: "/" },
            { name: "Acessórios", path: "/acessorios" },
            { name: item.name },
          ])}
        />
      )}
      <SealedDetailView
        item={item}
        freeShippingMinBRL={freeShippingMinBRL}
        rating={<ProductRatingLink reviews={reviews} />}
        christmasClosed={showChristmasClosed()}
        christmasMail={beforeChristmas()}
      />
      <Container className="pb-6">
        {reviews && <ProductReviewsSection reviews={reviews} card={false} />}
        {others.length > 0 && (
          <section className="mt-10">
            <SectionHead
              title="Mais acessórios"
              eyebrow="PROTEJA SUA COLECAO"
              size="md"
              action={{ label: "VER ACESSORIOS ›", href: "/acessorios" }}
            />
            <SealedGrid list={others} listId="acessorio_mais" listName="Mais acessórios" />
          </section>
        )}
      </Container>
    </>
  );
}
