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
import { pixelText } from "@/lib/format";
import type { GameHub } from "@/lib/game-hubs";
import { hubSingles, stockLine } from "@/lib/hub-shelf";
import { GAME_NAMES } from "@/lib/games";
import { showGiftPickup } from "@/lib/gift-pickup";
import { GIFT_SHELF_LINE, giftShelfItems } from "@/lib/gift-shelf";
import { guideBySlug, guidePath, guidesFor } from "@/lib/guides";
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

export async function hubMetadata(hub: GameHub): Promise<Metadata> {
  const { boxes, cards, live } = await shelfOf(hub);
  return {
    title: hub.title,
    description: `${hub.lead} ${stockLine(boxes, cards, false)} Pix ou cartão.`.replace(/\s+/g, " "),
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
      <Container className="py-9">
        <SectionHead title={hub.name} eyebrow={hub.eyebrow} size="md" heading="h1" />
        {/* G948 V1: no celular (< 768) a ordem muda só pelo CSS. Botões e 1 frase de estoque logo
            abaixo do H1, depois a 1ª grade; o texto, o presente e a caixa de frete descem para depois
            dela. A partir de 768 o bloco volta a ser block e a ordem é a do HTML, a de antes. */}
        <div className="flex flex-col md:block">
          <CategoryIntro className="order-5 max-md:mt-8">
            {hub.lead} <span className="hidden md:inline">{stockLine(boxes, cards)}</span> Pague por Pix ou cartão e
            receba em casa ou retire na loja.
          </CategoryIntro>
          {/* Até 24/12, a linha da retirada de Natal, igual à da home: logo depois da abertura. */}
          {gift && (
            <GiftPickupLine initial={showGiftPickup()} href={guidePath(gift)} className="order-6 mb-4 max-md:mt-4 sm:max-w-xl" />
          )}
          {hub.giftShelf && giftItems.length > 0 && (
            <GiftShelf
              initial={showGiftPickup()}
              title={hub.giftShelf.title}
              line={GIFT_SHELF_LINE}
              items={giftItems}
              className="order-7 mb-4 max-md:mt-4 sm:max-w-xl"
            />
          )}
          <ShippingFacts freeShippingMinBRL={freeShippingMinBRL} className="order-8" />
          <div className="order-1 flex flex-wrap gap-3 md:mt-5">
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
            {/* No celular, só SELADOS e CARTAS AVULSAS sob o H1 (G948): o guia de presente segue na
                lista de guias do fim da página. */}
            {gift && (
              <Link href={guidePath(gift)} className={`${chip} max-md:hidden`}>
                PRESENTE {pixelText(gameName)}
              </Link>
            )}
          </div>
          <p className="order-2 mt-3 text-[15px] leading-relaxed text-muted md:hidden">
            {stockLine(boxes, cards, true, "selados")}
          </p>

          {shown.length > 0 && (
            <section className="order-3 mt-6 md:mt-10">
              <SectionHead
                title={`Selados ${gameName} em estoque`}
                eyebrow="LACRADO E CONFERIDO"
                size="sm"
                // No celular o botão SELADOS logo acima já leva a /selado/{jogo}: sem a linha repetida.
                action={{ label: "VER TODOS ›", href: `/selado/${hub.game}`, className: "max-md:hidden" }}
              />
              <SealedGrid list={shown} listId={`hub_${hub.game}`} listName={hub.name} />
            </section>
          )}

          {singles.length > 0 && (
            <section className="order-4 mt-8 md:mt-10">
              <SectionHead
                title={`Cartas avulsas ${gameName} em estoque`}
                eyebrow="CONFERIDAS UMA A UMA"
                size="sm"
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
