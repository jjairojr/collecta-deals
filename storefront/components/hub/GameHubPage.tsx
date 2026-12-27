import Link from "next/link";
import type { Metadata } from "next";
import ShippingFacts from "@/components/ui/ShippingFacts";
import Container from "@/components/ui/Container";
import DocSection from "@/components/ui/DocSection";
import FaqSection from "@/components/ui/FaqSection";
import SectionHead from "@/components/ui/SectionHead";
import SealedGrid from "@/components/SealedGrid";
import SingleCard from "@/components/SingleCard";
import TrackViewItemList from "@/components/analytics/TrackViewItemList";
import GuideLinks from "@/components/guide/GuideLinks";
import GiftPickupLine from "@/components/promo/GiftPickupLine";
import GiftShelf from "@/components/promo/GiftShelf";
import { SealedCollectionLinks, SealedShelfLinks } from "@/components/sealed/SealedExtras";
import { CategoryIntro, SetLinks } from "@/components/singles/CategoryExtras";
import JsonLd from "@/components/seo/JsonLd";
import { loadCatalog } from "@/lib/catalog";
import { brl, pixelText } from "@/lib/format";
import { hubDescription, type GameHub } from "@/lib/game-hubs";
import { GAME_NAMES } from "@/lib/games";
import { showGiftPickup } from "@/lib/gift-pickup";
import { GIFT_SHELF_LINE, giftShelfItems } from "@/lib/gift-shelf";
import { guideBySlug, guidePath, guidesFor } from "@/lib/guides";
import { hubSingles } from "@/lib/hub-shelf";
import { liveCollections, liveShelves } from "@/lib/sealed-guide";
import { SEALED_PAYMENT, sealedShipping } from "@/lib/sealed-faq";
import { breadcrumbJsonLd, itemListJsonLd } from "@/lib/seo";
import { setsOf } from "@/lib/sets";

async function shelfOf(hub: GameHub) {
  const { sealed, singles, live } = await loadCatalog();
  const boxes = sealed.filter((s) => s.game === hub.game);
  const cards = singles.filter((s) => s.game === hub.game);
  return { sealed, boxes, cards, sets: setsOf(singles, hub.game), live };
}

// Na descrição (meta e og) vai sem preço: o trecho do Google fica velho quando o preço muda (G550).
function stockLine(
  all: { price: number; shipsFrom?: string }[],
  cards: { price: number }[],
  prices = true,
): string {
  const boxes = all.filter((s) => !s.shipsFrom); // a pre-order item is not in stock
  const from = (list: { price: number }[]) => (prices ? ` a partir de ${brl(Math.min(...list.map((s) => s.price)))}` : "");
  const parts = [
    boxes.length > 0 ? `${boxes.length} produtos selados${from(boxes)}` : "",
    cards.length > 0 ? `${cards.length} cartas avulsas${from(cards)}` : "",
  ].filter(Boolean);
  return parts.length > 0 ? `Em estoque hoje: ${parts.join(" e ")}.` : "";
}

export async function hubMetadata(hub: GameHub): Promise<Metadata> {
  const { boxes, cards, live } = await shelfOf(hub);
  return {
    title: hub.title,
    description: hubDescription(hub, boxes.filter((s) => !s.shipsFrom).length, cards.length),
    alternates: { canonical: hub.path },
    robots: live && boxes.length + cards.length > 0 ? undefined : { index: false },
  };
}

export default async function GameHubPage({ hub }: { hub: GameHub }) {
  const [{ sealed, boxes, cards, sets }, { freeShippingMinBRL }] = await Promise.all([shelfOf(hub), loadCatalog()]);
  const gameName = GAME_NAMES[hub.game];
  const shown = [...boxes].sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured))).slice(0, 8);
  // Lote 274 (E316): o guia de presente perto do topo, não só na lista de guias do fim da página.
  const gift = hub.giftGuide ? guideBySlug(hub.giftGuide) : undefined;
  // Lote 275 (E321): os produtos de presente, do estoque de hoje. Esgotado não entra.
  const giftItems = hub.giftShelf ? giftShelfItems(hub.giftShelf.picks, boxes) : [];
  // G948 V2: com menos de 6 selados, as cartas avulsas mais caras logo depois da grade de selados.
  const singles = hubSingles(cards, boxes.length);
  const chip = "arcade-press sticker rounded-[10px] bg-royal px-4 py-2.5 font-pixel text-[10px] text-white [--sh:4px]";
  return (
    <>
      <JsonLd data={breadcrumbJsonLd([{ name: "Collecta", path: "/" }, { name: hub.name }])} />
      {shown.length > 0 && (
        <JsonLd data={itemListJsonLd(`Selados ${gameName}`, shown.map((s) => `/selado/${s.slug}`))} />
      )}
      <Container className="py-9 max-sm:pt-4">
        <SectionHead title={hub.name} eyebrow={hub.eyebrow} size="sm" heading="h1" eyebrowDesktopOnly />
        {/* G743: no celular a lista de selados vem logo depois do título. Os botões, a abertura, o
            presente e o frete descem para depois dela, com as mesmas palavras e na mesma ordem do HTML. */}
        <div className="max-sm:flex max-sm:flex-col">
          <div className="max-sm:order-2">
            <CategoryIntro>
              {hub.lead} {stockLine(boxes, cards)} Pague por Pix ou cartão e receba em casa ou retire na loja.
            </CategoryIntro>
            {/* Até 24/12, a linha da retirada de Natal, igual à da home, logo depois da abertura. */}
            {gift && <GiftPickupLine initial={showGiftPickup()} href={guidePath(gift)} className="mb-4 sm:max-w-xl" />}
            {hub.giftShelf && giftItems.length > 0 && (
              <GiftShelf
                initial={showGiftPickup()}
                title={hub.giftShelf.title}
                line={GIFT_SHELF_LINE}
                items={giftItems}
                className="mb-4 sm:max-w-xl"
              />
            )}
            <ShippingFacts freeShippingMinBRL={freeShippingMinBRL} />
          </div>
          <div className="mt-5 flex flex-wrap gap-3 max-sm:order-1">
            {boxes.length > 0 && (
              <Link href={`/selado/${hub.game}`} className={chip}>
                SELADOS {pixelText(gameName)} · {boxes.length}
              </Link>
            )}
            {cards.length > 0 && (
              <Link href={`/singles/${hub.game}`} className={chip}>
                CARTAS AVULSAS · {cards.length}
              </Link>
            )}
            {gift && (
              <Link href={guidePath(gift)} className={chip}>
                PRESENTE {pixelText(gameName)}
              </Link>
            )}
          </div>

          {shown.length > 0 && (
            <section className="mt-10 max-sm:mt-0 max-sm:flex max-sm:flex-col">
              <SectionHead
                title={`Selados ${gameName} em estoque`}
                eyebrow="LACRADO E CONFERIDO"
                size="xs"
                eyebrowDesktopOnly
                actionBelowOnMobile
                action={{ label: "VER TODOS ›", href: `/selado/${hub.game}` }}
              />
              <SealedGrid list={shown} listId={`hub_${hub.game}`} listName={hub.name} shortPhoto />
            </section>
          )}
          {/* G948 V2: sem classe de ordem, no celular vem logo depois da grade de selados. */}
          {singles.length > 0 && (
            <section className="mt-10 max-sm:mt-8 max-sm:flex max-sm:flex-col">
              <SectionHead
                title={`Cartas avulsas ${gameName} em estoque`}
                eyebrow="CONFERIDAS UMA A UMA"
                size="xs"
                eyebrowDesktopOnly
                actionBelowOnMobile
                action={{ label: "VER TODAS ›", href: `/singles/${hub.game}` }}
              />
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 lg:gap-5">
                <TrackViewItemList
                  items={singles}
                  listId={`hub_${hub.game}_avulsas`}
                  listName={`${hub.name} · Cartas avulsas`}
                />
                {singles.map((s) => (
                  <SingleCard key={s.slug} item={s} showLanguage />
                ))}
              </div>
            </section>
          )}
        </div>

        <SealedShelfLinks title={`Selados de ${gameName} por formato e idioma`} shelves={liveShelves(sealed, hub.game)} />
        <SealedCollectionLinks title={`Coleções seladas de ${gameName}`} collections={liveCollections(sealed, hub.game)} />
        <SetLinks game={hub.game} name={gameName} sets={sets.slice(0, 18)} />

        <div className="mt-10 grid gap-4 sm:grid-cols-2">
          {hub.about.map((s) => (
            <DocSection key={s.title} title={s.title}>
              {s.body.map((p) => (
                <p key={p}>{p}</p>
              ))}
            </DocSection>
          ))}
        </div>

        <GuideLinks guides={guidesFor(hub.game)} title={`Guias de ${gameName}`} />
        <FaqSection items={[...hub.faq, sealedShipping(freeShippingMinBRL), SEALED_PAYMENT]} />
      </Container>
    </>
  );
}
