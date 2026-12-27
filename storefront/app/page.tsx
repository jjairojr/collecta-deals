import Link from "next/link";
import type { Metadata } from "next";
import Container from "@/components/ui/Container";
import SectionHead from "@/components/ui/SectionHead";
import SingleCard from "@/components/SingleCard";
import SealedCard from "@/components/SealedCard";
import FaqSection from "@/components/ui/FaqSection";
import TrackViewItemList from "@/components/analytics/TrackViewItemList";
import HolidayBanner from "@/components/promo/HolidayBanner";
import HeroCarousel from "@/components/home/HeroCarousel";
import HomeHero from "@/components/home/HomeHero";
import BoostersRow from "@/components/home/BoostersRow";
import ChristmasClosedNote, { OpenEveryDay } from "@/components/chrome/ChristmasClosedNote";
import { christmasClosedNote, newYearClosedNote, openEveryDay, pickupBeforeChristmas, showChristmasClosed } from "@/lib/christmas";
import NextEventBar from "@/components/home/NextEventBar";
import GiftPickupLine from "@/components/promo/GiftPickupLine";
import { GIFT_GUIDE_SLUG, showGiftPickup } from "@/lib/gift-pickup";
import { guideBySlug, guidePath } from "@/lib/guides";
import { eventLines, homeTournamentAnswer, nextDated, type EventLine } from "@/lib/events";
import { heroSlides } from "@/lib/hero";
import { loadCatalog } from "@/lib/catalog";
import { boostersRow } from "@/lib/boosters-row";
import { byRelevance } from "@/lib/sealed-sort";
import { loadVitrine } from "@/lib/vitrine";
import { loadStoreReviews } from "@/lib/avaliacoes-server";
import { HomeReviews } from "@/components/avaliacoes/StoreReviewsBlock";
import { homeGuides } from "@/lib/home-guides";
import { freeShippingBanner } from "@/lib/free-shipping";
import { pixelText } from "@/lib/format";
import { SEALED_PAYMENT, sealedShipping } from "@/lib/sealed-faq";
import type { FaqItem } from "@/lib/seo";
import { STORE, STORE_ADDRESS_LINE, STORE_GAMES, STORE_HOURS_TEXT } from "@/lib/store";

// A resposta dos torneios depende do quadro de /torneios (ver homeTournamentAnswer); a do envio,
// do mínimo do frete grátis do servidor, igual à do /selado (lote 167, G538).
const homeFaq = (next: EventLine | null, freeShippingMinBRL: number): FaqItem[] => [
  {
    q: "A Collecta tem loja física?",
    a: `Sim. Fica na ${STORE_ADDRESS_LINE}${openEveryDay() ? ", aberta todos os dias" : ""} (${STORE_HOURS_TEXT}). Dá para comprar na hora, retirar pedidos do site e jogar nas mesas da loja.${showChristmasClosed() ? ` ${christmasClosedNote()}` : newYearClosedNote() ? ` ${newYearClosedNote()}` : ""}`,
  },
  {
    q: "A Collecta tem torneios?",
    a: homeTournamentAnswer(next, STORE.instagramHandle),
  },
  {
    q: "Quais card games a Collecta vende?",
    a: `${STORE_GAMES}: produto selado, cartas avulsas e acessórios.`,
  },
  {
    q: "A Collecta vende cartinhas Pokémon originais?",
    a: "Sim, só produto oficial: booster box, ETB e blister com lacre de fábrica, e cartas avulsas conferidas uma a uma.",
  },
  sealedShipping(freeShippingMinBRL),
  SEALED_PAYMENT,
];

export const revalidate = 60;

// G848 (texto do Designer, 143 caracteres): a descrição da home diz que é loja física em Goiânia,
// com retirada grátis. Só a home: carrinho, checkout e conta ficam com a do layout. O og e o
// twitter repetem os campos do layout, porque o objeto da página troca o do layout inteiro.
const HOME_DESCRIPTION =
  "Loja física de card games em Goiânia, no Setor Oeste (Galeria Badra). Compre no site e retire grátis. Pokémon, One Piece e Riftbound originais.";

export async function generateMetadata(): Promise<Metadata> {
  const { live } = await loadCatalog();
  return {
    description: HOME_DESCRIPTION,
    openGraph: { type: "website", locale: "pt_BR", siteName: "Collecta", description: HOME_DESCRIPTION },
    twitter: { card: "summary_large_image", description: HOME_DESCRIPTION },
    alternates: { canonical: "/" },
    robots: live ? undefined : { index: false },
  };
}

export default async function HomePage() {
  // Real catalog; high-scores stay mock until the backend serves them.
  const [catalog, vitrine, reviews] = await Promise.all([loadCatalog(), loadVitrine(), loadStoreReviews()]);
  const { singles, sealed, accessories, games } = catalog;
  const slides = heroSlides(catalog, vitrine.heroSlides);
  const featured = [...singles].sort((a, b) => b.price - a.price).slice(0, 8);
  // Lote 271: destaque, depois promoção, depois a ordem do cadastro (o mesmo "Mais relevantes" do /selado).
  const byFeatured = byRelevance(sealed);
  const pokemonSealed = byFeatured.filter((s) => s.game === "pokemon").slice(0, 8);
  const otherSealed = byFeatured.filter((s) => s.game !== "pokemon").slice(0, 4);
  const pickedAccessories = accessories.filter((a) => a.featured);
  const featuredAccessories =
    pickedAccessories.length > 0 ? pickedAccessories : accessories.slice(0, 4);
  // O torneio marcado do quadro de /torneios; no dia seguinte a ele a faixa some sozinha.
  const nextEvent = nextDated(eventLines());
  // The free shipping seal of the hero, from the server's minimum; null without one (lote 164).
  const freeShipping = freeShippingBanner(catalog.freeShippingMinBRL);
  const guides = homeGuides();
  // Lote 274: até 24/12, a linha da retirada de Natal no alto, com link para o guia de presente.
  const gift = guideBySlug(GIFT_GUIDE_SLUG);
  // G1361: até 10/01, os boosters avulsos do menor preço, antes do carrossel.
  const boosters = boostersRow(sealed);
  return (
    <>
      {gift && <GiftPickupLine bar initial={showGiftPickup()} href={guidePath(gift)} />}
      {nextEvent && <NextEventBar event={nextEvent} />}
      <BoostersRow items={boosters} />
      {slides.length > 0 ? (
        // With a live carousel the home shows only the top bar and the carousel;
        // the gift banner comes back only when there is no live slide.
        <HeroCarousel slides={slides} variant={vitrine.heroStyle ?? "rosa"} freeShipping={freeShipping} />
      ) : (
        <>
          {vitrine.banner && <HolidayBanner banner={vitrine.banner} />}
          <HomeHero freeShipping={freeShipping} />
        </>
      )}

      {/* Selados Pokémon */}
      {pokemonSealed.length > 0 && (
        <Container className="py-10">
          <SectionHead
            title="Selados Pokémon"
            eyebrow="BOOSTER BOX · BLISTER · BOX COLEÇÃO"
            action={{ label: "VER TODOS ›", href: "/selado/pokemon" }}
          />
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 lg:gap-5">
            <TrackViewItemList
              items={pokemonSealed}
              listId="home_selados_pokemon"
              listName="Home · Selados Pokémon"
            />
            {pokemonSealed.map((s) => (
              <SealedCard key={s.slug} item={s} />
            ))}
          </div>
        </Container>
      )}

      {/* Guias (G595, lote 182): depois dos selados Pokémon, para o 1º preço não descer. */}
      {guides.length > 0 && (
        <Container className="py-6">
          <SectionHead
            size="sm"
            title="Antes de comprar"
            eyebrow="GUIAS DA COLLECTA"
            action={{ label: "VER TODOS ›", href: "/guia" }}
          />
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {guides.map((g) => (
              <li key={g.href}>
                <Link
                  href={g.href}
                  className="arcade-press sticker flex h-full min-h-11 items-center justify-between gap-3 rounded-[10px] bg-surface px-4 py-2.5 text-sm font-bold leading-snug text-white"
                >
                  <span>{g.label}</span>
                  <span aria-hidden="true" className="shrink-0 font-pixel text-[10px] text-brand">
                    ›
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Container>
      )}

      {/* Outros selados */}
      {otherSealed.length > 0 && (
        <Container className="py-6">
          <SectionHead
            title={pokemonSealed.length > 0 ? "Outros selados" : "Produtos selados"}
            action={{ label: "VER TODOS ›", href: "/selado" }}
          />
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 lg:gap-5">
            <TrackViewItemList
              items={otherSealed}
              listId="home_selados"
              listName="Home · Produtos selados"
            />
            {otherSealed.map((s) => (
              <SealedCard key={s.slug} item={s} />
            ))}
          </div>
        </Container>
      )}

      {/* Singles em destaque */}
      {featured.length > 0 && (
        <Container className="py-6">
          <SectionHead
            title="Singles em destaque"
            action={{ label: "VER TODAS ›", href: "/singles" }}
          />
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 lg:gap-5">
            <TrackViewItemList
              items={featured}
              listId="home_destaques"
              listName="Home · Singles em destaque"
            />
            {featured.map((s) => (
              <SingleCard key={s.slug} item={s} showLanguage />
            ))}
          </div>
        </Container>
      )}

      {/* Acessórios */}
      {featuredAccessories.length > 0 && (
        <Container className="py-6">
          <SectionHead
            title="Acessórios"
            action={{ label: "VER TODOS ›", href: "/acessorios" }}
          />
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 lg:gap-5">
            <TrackViewItemList
              items={featuredAccessories}
              listId="home_acessorios"
              listName="Home · Acessórios"
            />
            {featuredAccessories.map((a) => (
              <SealedCard key={a.slug} item={a} />
            ))}
          </div>
        </Container>
      )}

      {reviews && (
        <Container>
          <HomeReviews reviews={reviews} />
        </Container>
      )}

      <Container className="py-10">
        <section
          className="sticker rounded-[14px] bg-surface p-6 sm:p-8"
          style={{ ["--sh" as string]: "6px" }}
        >
          <h2 className="font-display text-3xl font-bold leading-none text-white">
            Loja de card games em Goiânia
          </h2>
          <p className="mt-4 max-w-3xl text-[15px] leading-relaxed text-muted">
            A Collecta é uma loja de TCG: vende{" "}
            <Link href="/selado" className="text-brand-soft underline-offset-4 hover:underline">
              produto selado
            </Link>{" "}
            (booster box, ETB, blister e decks), cartas avulsas e acessórios de
            Pokémon, One Piece, Riftbound e mais. Procurando{" "}
            <Link href="/cartinhas-pokemon" className="text-brand-soft underline-offset-4 hover:underline">
              cartinhas Pokémon
            </Link>
            ? Tem selado em português, inglês, japonês e chinês. Cada produto é
            conferido antes do envio; você paga por Pix ou cartão e retira na
            loja ou recebe em todo o Brasil.
          </p>
          <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-muted">
            Loja física na {STORE_ADDRESS_LINE}
            <OpenEveryDay initial={openEveryDay()}>, aberta todos os dias</OpenEveryDay> ({STORE_HOURS_TEXT}).{" "}
            <Link href="/loja" className="text-brand-soft underline-offset-4 hover:underline">
              Veja como chegar
            </Link>
            .
          </p>
          <ChristmasClosedNote initial={showChristmasClosed()} pickup={pickupBeforeChristmas()} newYear={newYearClosedNote()} className="mt-2 max-w-3xl text-[15px] font-bold leading-relaxed text-white" />
          <div className="mt-6 flex flex-wrap gap-3">
            {games.map((g) => (
              <Link
                key={g.id}
                href={`/singles/${g.id}`}
                className="arcade-press sticker rounded-[10px] bg-royal px-4 py-2.5 font-pixel text-[10px] text-white [--sh:4px]"
              >
                CARTAS {pixelText(g.name)}
              </Link>
            ))}
          </div>
        </section>
        <FaqSection title="Perguntas sobre a loja" items={homeFaq(nextEvent, catalog.freeShippingMinBRL)} />
      </Container>
    </>
  );
}
