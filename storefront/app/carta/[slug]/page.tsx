import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import MarketPrice from "@/components/product/MarketPrice";
import SingleDetailView from "@/components/product/SingleDetailView";
import SingleCard from "@/components/SingleCard";
import TrackViewItemList from "@/components/analytics/TrackViewItemList";
import JsonLd from "@/components/seo/JsonLd";
import Container from "@/components/ui/Container";
import SectionHead from "@/components/ui/SectionHead";
import { loadCatalog, loadSingleDetail } from "@/lib/catalog";
import { CONDITION_MEANINGS } from "@/lib/condition";
import { freeShippingRule } from "@/lib/free-shipping";
import { gradeAnswer } from "@/lib/grade";
import { breadcrumbJsonLd, productOpenGraph, singleProductJsonLd } from "@/lib/seo";
import { withCardArt } from "@/lib/card-art";
import { sealedForSet } from "@/lib/sealed-links";
import SealedLinkLine from "@/components/sealed/SealedLinkLine";
import { loadMarket } from "@/lib/market";
import { relatedCards } from "@/lib/related-cards";
import { baseCardName, setPath } from "@/lib/sets";
import type { Single } from "@/lib/types";
import { SEM_JUROS } from "@/lib/payment";
import { cardDescription, cardHeading, cardTitle, collectionNamed } from "@/lib/titles";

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
    openGraph: productOpenGraph(`/carta/${slug}`, item.imageURL),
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
  const [{ singles, sealed, freeShippingMinBRL }, market] = await Promise.all([loadCatalog(), loadMarket(item)]);
  const base = baseCardName(item.name);
  const { versions, sameName, sameSet } = relatedCards(item, singles);
  // Lote 181: o mesmo nome do título da aba, "Reinado Delta (DLR)".
  const collection = collectionNamed(item.game, item.set);
  return (
    <>
      {live && <JsonLd data={singleProductJsonLd(item, freeShippingMinBRL)} />}
      {live && (
        <JsonLd
          data={breadcrumbJsonLd([
            { name: "Collecta", path: "/" },
            { name: item.gameLabel, path: `/singles/${item.game}` },
            { name: collection, path: setPath(item.game, item.set) },
            { name: cardLabel(item) },
          ])}
        />
      )}
      <SingleDetailView item={item} freeShippingMinBRL={freeShippingMinBRL} />
      <Container className="pb-6">
        <div className="-mt-4 mb-10 max-w-2xl lg:ml-auto lg:w-[55%]">
          <MarketPrice rows={market} cardLabel={cardLabel(item)} />
          <SealedLinkLine
            lead={`Da mesma coleção, lacrado:`}
            items={sealedForSet(item.game, item.set, sealed)}
            className="mt-4"
          />
        </div>
        <RelatedGrid
          title={`Outras versões de ${base} ${item.number}`}
          eyebrow="MESMA CARTA, OUTRA VARIANTE OU CONDICAO"
          items={versions}
          listId="carta_versoes"
        />
        <RelatedGrid
          title={`Mais cartas de ${base}`}
          eyebrow="OUTRAS CARTAS DO MESMO PERSONAGEM"
          items={sameName}
          listId="carta_mesmo_nome"
        />
        <RelatedGrid
          title={`Mais cartas de ${collection}`}
          eyebrow={`COLECAO ${item.set}`}
          items={sameSet}
          listId="carta_mesmo_set"
          action={{ label: "VER A COLECAO ›", href: setPath(item.game, item.set) }}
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
            {/* Lote 190 (G607): o slab não tem condição NM/SP/MP/HP, tem nota. */}
            {item.grade ? (
              <div>
                <dt className="font-bold text-white">O que é {item.grade}?</dt>
                <dd className="mt-1">{gradeAnswer(item.grade)}</dd>
              </div>
            ) : (
              <div>
                <dt className="font-bold text-white">O que significa condição {item.condition}?</dt>
                <dd className="mt-1">
                  {item.condition === "NM"
                    ? "Quase nova (Near Mint): carta sem marcas de uso visíveis, bordas e superfície íntegras, como saiu do booster."
                    : `A condição descreve o estado de conservação da carta: ${CONDITION_MEANINGS}.`}
                </dd>
              </div>
            )}
            <div>
              <dt className="font-bold text-white">Como é o envio?</dt>
              <dd className="mt-1">
                {/* Slab: sem "sleeve e toploader" e sem dizer como embala até a loja confirmar. */}
                {item.grade
                  ? "Envio para todo o Brasil com código de rastreio."
                  : "Carta em sleeve e toploader, embalagem rígida e envio para todo o Brasil com código de rastreio."}{" "}
                Em Goiânia você pode retirar na loja sem frete.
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

// Lote 185: a trilha e o preço de mercado usam o texto do h1 ("Klinklang 141/086").
function cardLabel(item: Single): string {
  return cardHeading(item);
}

function RelatedGrid({
  title,
  eyebrow,
  items,
  listId,
  action,
}: {
  title: string;
  eyebrow: string;
  items: Single[];
  listId: string;
  action?: { label: string; href: string };
}) {
  if (items.length === 0) {
    return null;
  }
  return (
    <section className="mb-10">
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
