import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import Breadcrumb from "@/components/ui/Breadcrumb";
import Container from "@/components/ui/Container";
import FaqSection from "@/components/ui/FaqSection";
import SectionHead from "@/components/ui/SectionHead";
import SealedGrid from "@/components/SealedGrid";
import { CategoryIntro } from "@/components/singles/CategoryExtras";
import { SealedCollectionLinks, SealedShelfLinks } from "@/components/sealed/SealedExtras";
import AlsoInCollection from "@/components/sealed/AlsoInCollection";
import SealedLinkLine from "@/components/sealed/SealedLinkLine";
import ContentsText from "@/components/sealed/ContentsText";
import GuideLinks from "@/components/guide/GuideLinks";
import JsonLd from "@/components/seo/JsonLd";
import { loadCatalog } from "@/lib/catalog";
import { brl, pixelText } from "@/lib/format";
import { GAME_NAMES, gamePixel } from "@/lib/games";
import { guidesFor } from "@/lib/guides";
import { LIST_PRIORITY } from "@/lib/list-priority";
import { shipsByPromise, stockCount } from "@/lib/preorder";
import {
  alsoInCollection,
  collectionBySlug,
  collectionItems,
  collectionPath,
  contentsOf,
  languageOf,
  liveCollections,
  liveShelves,
  MIN_COLLECTION_ITEMS,
  releaseLabel,
  shelfBySlug,
  shelfPath,
  type SealedCollection,
  type SealedShelf,
} from "@/lib/sealed-guide";
import { sealedForShelf } from "@/lib/sealed-links";
import { byLowestPrice } from "@/lib/sealed-sort";
import { collectionFaq, SEALED_ORIGINAL, sealedShipping, shelfPriceFaq } from "@/lib/sealed-faq";
import { breadcrumbJsonLd, itemListJsonLd, sealedListName } from "@/lib/seo";
import { sealedStockFit } from "@/lib/stock-words";
import { sealedCollectionTitle } from "@/lib/titles";
import type { Sealed } from "@/lib/types";

export const revalidate = 60;

export async function generateStaticParams() {
  const { sealed } = await loadCatalog();
  return [
    ...liveCollections(sealed).map(({ collection }) => ({ slug: collection.game, colecao: collection.slug })),
    ...liveShelves(sealed).map(({ shelf }) => ({ slug: shelf.game, colecao: shelf.slug })),
  ];
}

type Found =
  | { kind: "collection"; collection: SealedCollection; items: Sealed[]; sealed: Sealed[]; live: boolean; freeShippingMinBRL: number }
  | { kind: "shelf"; shelf: SealedShelf; items: Sealed[]; sealed: Sealed[]; live: boolean; freeShippingMinBRL: number };

async function resolve(game: string, slug: string): Promise<Found | null> {
  if (!GAME_NAMES[game]) {
    return null;
  }
  const collection = collectionBySlug(game, slug);
  const shelf = shelfBySlug(game, slug);
  if (!collection && !shelf) {
    return null;
  }
  const { sealed, live, freeShippingMinBRL } = await loadCatalog();
  if (collection) {
    return { kind: "collection", collection, items: collectionItems(collection, sealed), sealed, live, freeShippingMinBRL };
  }
  if (shelf) {
    return { kind: "shelf", shelf, items: sealed.filter((s) => s.game === game && shelf.test(s)), sealed, live, freeShippingMinBRL };
  }
  return null;
}

function lowest(items: Sealed[]): number {
  return Math.min(...items.map((s) => s.price));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string; colecao: string }>;
}): Promise<Metadata> {
  const { slug, colecao } = await params;
  const found = await resolve(slug, colecao);
  if (!found || found.items.length < MIN_COLLECTION_ITEMS) {
    return {};
  }
  const { items, live } = found;
  if (found.kind === "shelf") {
    return {
      title: found.shelf.title,
      description: `${stockCount(items, ...found.shelf.count)} na Collecta. Lacre original, Pix ou cartão, envio para todo o Brasil e retirada na loja em Goiânia.`,
      alternates: { canonical: shelfPath(found.shelf) },
      robots: live && !found.shelf.adOnly ? undefined : { index: false },
    };
  }
  const { collection } = found;
  return {
    // G1223 V18-3 e V18-4: title até 60 com a marca e description até 155.
    title: sealedCollectionTitle(collection.name),
    // V18-5: os tipos em palavra de frase, com o booster avulso e o kit, como na lista do jogo.
    description: sealedStockFit(collection.short, items, [". Lacre original, Pix ou cartão e envio para todo o Brasil.", ". Lacre original e envio para todo o Brasil."], true),
    alternates: { canonical: collectionPath(collection) },
    robots: live ? undefined : { index: false },
  };
}

// No celular a tabela não cabe: cada produto vira um bloco, com nome, o que vem e
// preço um embaixo do outro, e o bloco inteiro abre o produto. De 640px para cima
// continua tabela. Os papéis (role) são para o leitor de tela, que perde a tabela
// quando ela vira bloco.
function PriceTable({ title, items }: { title: string; items: Sealed[] }) {
  return (
    <section className="sticker mt-10 rounded-[14px] bg-surface p-5 sm:p-8 [--sh:6px]">
      <h2 className="font-display text-3xl font-bold leading-none text-white">{title}</h2>
      <table role="table" className="mt-5 block w-full text-left text-[14px] sm:table">
        <thead role="rowgroup" className="sr-only sm:not-sr-only sm:table-header-group">
          <tr role="row" className="font-pixel text-[8px] text-faint">
            <th role="columnheader" className="pb-2 pr-4 font-normal">PRODUTO</th>
            <th role="columnheader" className="pb-2 pr-4 font-normal">O QUE VEM</th>
            <th role="columnheader" className="pb-2 font-normal">PRECO NO PIX</th>
          </tr>
        </thead>
        <tbody role="rowgroup" className="block sm:table-row-group">
          {items.map((s) => {
            const language = languageOf(s);
            const contents = contentsOf(s);
            return (
              <tr
                key={s.slug}
                role="row"
                className="relative block border-t-2 border-outline py-4 align-top text-white last:pb-0 sm:static sm:table-row sm:py-0"
              >
                <td role="cell" className="block sm:table-cell sm:py-3 sm:pr-4">
                  <Link
                    href={`/selado/${s.slug}`}
                    className="text-[17px] font-bold leading-[1.3] underline decoration-brand decoration-2 underline-offset-4 after:absolute after:inset-0 sm:text-[14px] sm:leading-normal sm:no-underline sm:decoration-auto sm:decoration-current sm:after:hidden sm:hover:underline"
                  >
                    {s.headline ?? s.name}
                  </Link>
                  {language ? (
                    <span className={`mt-1 block text-[13px] text-muted sm:mt-0 sm:text-[12px] ${s.language ? "" : "sm:hidden"}`}>
                      {language}
                    </span>
                  ) : null}
                  {shipsByPromise(s) ? <span className="mt-1 block text-[12px] text-brand">{shipsByPromise(s)}</span> : null}
                </td>
                <td
                  role="cell"
                  className={`mt-2 text-[15px] leading-[1.45] text-[#c9c9d1] sm:mt-0 sm:table-cell sm:py-3 sm:pr-4 sm:text-[14px] sm:leading-normal sm:text-muted ${contents ? "block" : "hidden"}`}
                >
                  {contents ? <ContentsText text={contents} /> : "Produto lacrado de fábrica."}
                </td>
                <td role="cell" className="mt-2 block text-[18px] font-bold leading-[1.3] sm:mt-0 sm:table-cell sm:whitespace-nowrap sm:py-3 sm:text-[14px] sm:leading-normal">
                  {brl(s.price)}
                  <span className="text-[13px] font-normal text-[#c9c9d1] sm:hidden"> no Pix</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

function BackLinks({ game, gameName, more = [] }: { game: string; gameName: string; more?: Sealed[] }) {
  return (
    <>
      <SealedLinkLine lead="Também na loja:" items={more} className="mt-8" />
      <p className="mt-8 text-sm text-muted">
        <Link href={`/selado/${game}`} className="text-brand-soft underline-offset-4 hover:underline">
          Ver todos os selados de {gameName}
        </Link>{" "}
        ·{" "}
        <Link href={`/singles/${game}`} className="text-brand-soft underline-offset-4 hover:underline">
          Cartas avulsas de {gameName}
        </Link>
      </p>
    </>
  );
}

export default async function SealedCollectionPage({
  params,
}: {
  params: Promise<{ slug: string; colecao: string }>;
}) {
  const { slug, colecao } = await params;
  const found = await resolve(slug, colecao);
  if (!found) {
    notFound();
  }
  const { items, sealed } = found;
  if (items.length < MIN_COLLECTION_ITEMS) {
    redirect(`/selado/${slug}`);
  }
  const gameName = GAME_NAMES[slug];
  const name = found.kind === "shelf" ? found.shelf.name : found.collection.name;
  const short = found.kind === "shelf" ? found.shelf.short : found.collection.short;
  const sorted = byLowestPrice(items);
  const also = found.kind === "collection" ? alsoInCollection(found.collection, sealed) : undefined;
  return (
    <>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "Collecta", path: "/" },
          { name: `Selados ${gameName}`, path: `/selado/${slug}` },
          { name },
        ])}
      />
      {/* G1329: sem "Selados Selados" nas prateleiras que já começam assim. */}
      <JsonLd data={itemListJsonLd(sealedListName(name), sorted.map((s) => `/selado/${s.slug}`))} />
      <Container className="py-9 max-sm:pt-4">
        <Breadcrumb
          items={[
            { label: gamePixel(slug, gameName), href: `/selado/${slug}` },
            { label: "SELADOS", href: `/selado/${slug}` },
            { label: pixelText(short), hideOnMobile: true },
          ]}
        />
        {/* G742: no celular a lista vem logo depois do título; os 2 textos descem para depois dela. */}
        {found.kind === "collection" ? (
          <>
            <div className="mt-6 max-sm:mt-3">
              <SectionHead
                title={found.collection.name}
                eyebrow={
                  found.collection.released
                    ? `LANCAMENTO ${releaseLabel(found.collection.released)}`
                    : "COLECAO SELADA"
                }
                size="sm"
                heading="h1"
                eyebrowDesktopOnly
              />
            </div>
            <div className="max-sm:flex max-sm:flex-col">
              <div className="max-sm:order-last">
                <CategoryIntro>{found.collection.summary}</CategoryIntro>
              </div>
              {also && <AlsoInCollection {...also} />}
              <div className="max-sm:order-last">
                <CategoryIntro>
                  {stockCount(items, "produto selado", "produtos selados", ` de ${short}`)} na Collecta, a partir de {brl(lowest(items))}, com
                  lacre original e conferidos antes do envio. Pix ou cartão, envio para todo o Brasil ou retirada na loja em
                  Goiânia.
                  {found.collection.nameEN && found.collection.nameEN !== short
                    ? ` Em inglês, a coleção se chama ${found.collection.nameEN}.`
                    : ""}
                </CategoryIntro>
              </div>
              <div className={also ? "mt-8 max-sm:mt-3" : "mt-8 max-sm:mt-0"}>
                <SealedGrid list={sorted} listId={`colecao_${colecao}`} listName={name} priorityCount={LIST_PRIORITY} shortPhoto />
              </div>
            </div>
            <PriceTable title={`O que vem em cada produto de ${short}`} items={sorted} />
            <FaqSection items={collectionFaq(found.collection, sorted, found.freeShippingMinBRL)} />
          </>
        ) : (
          <>
            <div className="mt-6 max-sm:mt-3">
              <SectionHead title={name} eyebrow={`SELADOS ${gamePixel(slug, gameName)}`} size="sm" heading="h1" eyebrowDesktopOnly />
            </div>
            <div className="max-sm:flex max-sm:flex-col">
              <div className="max-sm:order-last">
                <CategoryIntro>{found.shelf.summary}</CategoryIntro>
                <CategoryIntro>
                  Hoje são {stockCount(items, "produto", "produtos")} na Collecta, de {brl(lowest(items))} a{" "}
                  {brl(Math.max(...items.map((s) => s.price)))} no Pix, com lacre original e conferidos antes do envio. Envio
                  para todo o Brasil ou retirada na loja em Goiânia.
                </CategoryIntro>
              </div>
              <div className="mt-8 max-sm:mt-0">
                <SealedGrid list={sorted} listId={`prateleira_${colecao}`} listName={name} priorityCount={LIST_PRIORITY} shortPhoto />
              </div>
            </div>
            <PriceTable title={`Preços de ${short} hoje`} items={sorted} />
            {!found.shelf.adOnly && (
              <SealedCollectionLinks title={`Coleções de ${gameName}`} collections={liveCollections(sealed, slug)} />
            )}
            <FaqSection items={[shelfPriceFaq(found.shelf, sorted), ...found.shelf.faq, SEALED_ORIGINAL, sealedShipping(found.freeShippingMinBRL)]} />
          </>
        )}
        {found.kind === "shelf" && found.shelf.adOnly ? null : (
          <>
            <SealedShelfLinks
              title={`Selados de ${gameName} por formato e idioma`}
              shelves={liveShelves(sealed, slug).filter(({ shelf }) => shelf.slug !== colecao)}
            />
            <GuideLinks guides={guidesFor(slug)} />
          </>
        )}
        <BackLinks
          game={slug}
          gameName={gameName}
          more={found.kind === "shelf" && !found.shelf.adOnly ? sealedForShelf(slug, colecao, sealed, items) : []}
        />
      </Container>
    </>
  );
}
