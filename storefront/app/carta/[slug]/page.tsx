import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import MarketPrice from "@/components/product/MarketPrice";
import SingleDetailView from "@/components/product/SingleDetailView";
import SingleCard from "@/components/SingleCard";
import TrackViewItemList from "@/components/analytics/TrackViewItemList";
import JsonLd from "@/components/seo/JsonLd";
import { ProductRatingLink, ProductReviewsSection } from "@/components/avaliacoes/ProductReviews";
import Container from "@/components/ui/Container";
import SectionHead from "@/components/ui/SectionHead";
import { loadProductReviews } from "@/lib/avaliacoes-server";
import { loadCatalog, loadSingleDetail } from "@/lib/catalog";
import { freeShippingRule } from "@/lib/free-shipping";
import { breadcrumbJsonLd, productOpenGraph, productTwitter, singleProductJsonLd, singleSharePhoto } from "@/lib/seo";
import { withCardArt } from "@/lib/card-art";
import { sealedForSet } from "@/lib/sealed-links";
import SealedLinkLine from "@/components/sealed/SealedLinkLine";
import { loadMarket } from "@/lib/market";
import { relatedCards } from "@/lib/related-cards";
import { cardBanner, cardNext, cardsListPath, otherVersion } from "@/lib/sold-out-next";
import { baseCardName, cardSetHref, setLabel, setPath } from "@/lib/sets";
import { cardTrailJsonLd } from "@/lib/card-trail";
import type { Single } from "@/lib/types";
import { SEM_JUROS } from "@/lib/payment";
import { cardDescription, cardTitle } from "@/lib/titles";
import { beforeChristmas, showChristmasClosed } from "@/lib/christmas";

export const revalidate = 60;

// Without this the route is server-rendered on demand and never lands in the
// CDN. Listing the slugs turns every card into an ISR page; cards added between
// builds still render on first request.
export async function generateStaticParams() {
  const { singles } = await loadCatalog();
  return singles.map((s) => ({ slug: s.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const res = await loadSingleDetail(slug);
  if (!res || "redirect" in res) {
    return { title: "Carta não encontrada" };
  }
  const { live } = res;
  const item = await withCardArt(res.item);
  // Lote 174 (G562): nome, número/total, coleção e jogo, sem preço. Igual em estoque e esgotada.
  return {
    title: { absolute: cardTitle(item) },
    description: cardDescription(item),
    alternates: { canonical: `/carta/${slug}` },
    robots: live ? undefined : { index: false },
    openGraph: productOpenGraph(`/carta/${slug}`, singleSharePhoto(item)),
    twitter: productTwitter(singleSharePhoto(item)),
  };
}

export default async function CartaPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const res = await loadSingleDetail(slug);
  if (!res) {
    notFound();
  }
  if ("redirect" in res) {
    permanentRedirect(res.redirect);
  }
  const { live } = res;
  const item = await withCardArt(res.item);
  const [{ singles, sealed, freeShippingMinBRL }, market, reviews] = await Promise.all([
    loadCatalog(),
    loadMarket(item),
    loadProductReviews(item.sku),
  ]);
  const base = baseCardName(item.name);
  const { versions, sameName, sameSet } = relatedCards(item, singles);
  const collection = setLabel(item.game, item.set);
  // G1126: uma conta só para a trilha visível e o BreadcrumbList.
  const setHref = cardSetHref(singles, item.game, item.set);
  // Lote 247 (G746, G516/Y1): a esgotada leva à outra versão à venda, ou à primeira grade de
  // cartas da página; sem grade, à lista do jogo. G1020: jogo sem carta à venda, todos os jogos.
  // G1159: a grade da coleção vem antes da do personagem, então é a primeira.
  const firstGrid = sameSet.length > 0 ? GRID_SAME_SET : sameName.length > 0 ? GRID_SAME_NAME : undefined;
  const soldOutNext = item.soldOut
    ? cardNext(otherVersion(versions), firstGrid, cardsListPath(item.game, singles))
    : undefined;
  // G1193: a faixa do alto (só no celular) e o isSimilarTo do JSON-LD, com a versão do botão.
  const forSale = item.soldOut ? otherVersion(versions) : undefined;
  const soldOutBanner = cardBanner(forSale);
  return (
    <>
      {live && <JsonLd data={singleProductJsonLd(item, freeShippingMinBRL, reviews, forSale)} />}
      {live && (
        <JsonLd
          data={breadcrumbJsonLd(cardTrailJsonLd(item, setHref, cardLabel(item)))}
        />
      )}
      <SingleDetailView
        item={item}
        freeShippingMinBRL={freeShippingMinBRL}
        rating={<ProductRatingLink reviews={reviews} />}
        christmasClosed={showChristmasClosed()}
        christmasMail={beforeChristmas()}
        soldOutNext={soldOutNext}
        soldOutBanner={soldOutBanner}
        setHref={setHref}
      />
      <Container className="pb-6">
        <div className="-mt-4 mb-10 max-w-2xl lg:ml-auto lg:w-[55%]">
          <MarketPrice rows={market} cardLabel={cardLabel(item)} />
          <SealedLinkLine
            lead={`Da mesma coleção, lacrado:`}
            items={sealedForSet(item.game, item.set, sealed)}
            className="mt-4"
          />
        </div>
        <ProductReviewsSection reviews={reviews} card className="mb-10" />
        <RelatedGrid
          title={`Outras versões de ${base} ${item.number}`}
          eyebrow="MESMA CARTA, OUTRA VARIANTE OU CONDICAO"
          items={versions}
          listId="carta_versoes"
        />
        {/* G1159: a coleção antes do personagem; Outras versões continua primeiro. */}
        <RelatedGrid
          title={`Mais cartas de ${collection}`}
          eyebrow={`COLECAO ${item.set}`}
          items={sameSet}
          listId="carta_mesmo_set"
          id={GRID_SAME_SET}
          action={{ label: "VER A COLECAO ›", href: setPath(item.game, item.set) }}
        />
        <RelatedGrid
          title={`Mais cartas de ${base}`}
          eyebrow="OUTRAS CARTAS DO MESMO PERSONAGEM"
          items={sameName}
          listId="carta_mesmo_nome"
          id={GRID_SAME_NAME}
        />
        <section className="sticker rounded-[14px] bg-surface p-6 sm:p-8 [--sh:6px]">
          <h2 className="font-display text-3xl font-bold leading-none text-white">Perguntas frequentes</h2>
          <dl className="mt-5 grid gap-5 text-sm leading-relaxed text-[#c9c9d1] sm:grid-cols-2">
            <div>
              <dt className="font-bold text-white">A carta é original?</dt>
              <dd className="mt-1">
                Sim. Só vendemos cartas oficiais de {item.gameLabel}. Cada uma é conferida à mão antes de entrar no
                estoque e de novo antes do envio.
              </dd>
            </div>
            <div>
              <dt className="font-bold text-white">O que significa condição {item.condition}?</dt>
              <dd className="mt-1">
                {item.condition === "NM"
                  ? "Near Mint: carta sem marcas de uso visíveis, bordas e superfície íntegras, como saiu do booster."
                  : "A condição descreve o estado de conservação da carta (NM, LP, MP, HP)."}
              </dd>
            </div>
            <div>
              <dt className="font-bold text-white">Como é o envio?</dt>
              <dd className="mt-1">
                Carta em sleeve e toploader, embalagem rígida e envio para todo o Brasil com código de rastreio. Em Goiânia você pode retirar na loja sem frete.
                {freeShippingMinBRL > 0 && (
                  <> {freeShippingRule(freeShippingMinBRL)}</>
                )}
              </dd>
            </div>
            <div>
              <dt className="font-bold text-white">Como pagar?</dt>
              <dd className="mt-1">
                Pix ou cartão em até 6x{SEM_JUROS} pelo Mercado Pago, direto no checkout do site. Também dá para fechar pelo
                WhatsApp. Devolução em até 7 dias conforme a{" "}
                <Link href="/politica-de-devolucao" className="text-brand-soft underline-offset-4 hover:underline">
                  política de trocas
                </Link>
                .
              </dd>
            </div>
          </dl>
        </section>
      </Container>
    </>
  );
}

const GRID_SAME_NAME = "mais-cartas-do-personagem";
const GRID_SAME_SET = "mais-cartas-da-colecao";

function cardLabel(item: Single): string {
  return `${item.name} ${item.number}${item.variant ? ` ${item.variant}` : ""}`;
}

function RelatedGrid({
  title,
  eyebrow,
  items,
  listId,
  action,
  id,
}: {
  title: string;
  eyebrow: string;
  items: Single[];
  listId: string;
  action?: { label: string; href: string };
  /** A âncora do botão VER OUTRAS CARTAS da esgotada (lote 247). */
  id?: string;
}) {
  if (items.length === 0) {
    return null;
  }
  return (
    <section id={id} className="mb-10 scroll-mt-24">
      <SectionHead title={title} eyebrow={eyebrow} size="md" action={action} />
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 lg:gap-5">
        <TrackViewItemList items={items} listId={listId} listName={title} />
        {items.map((s) => (
          <SingleCard key={`${listId}-${s.slug}`} item={s} showLanguage />
        ))}
      </div>
    </section>
  );
}
