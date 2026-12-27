import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import TrackPageEvent from "@/components/analytics/TrackPageEvent";
import ChristmasClosedNote, { OpenEveryDay } from "@/components/chrome/ChristmasClosedNote";
import TrackedLink from "@/components/chrome/TrackedLink";
import WhatsAppLink from "@/components/chrome/WhatsAppLink";
import StorePickupCard from "@/components/promo/StorePickupCard";
import JsonLd from "@/components/seo/JsonLd";
import Container from "@/components/ui/Container";
import SectionHead from "@/components/ui/SectionHead";
import { newYearClosedNote, openEveryDay, pickupBeforeChristmas, showChristmasClosed } from "@/lib/christmas";
import { showGiftPickup } from "@/lib/gift-pickup";
import { breadcrumbJsonLd } from "@/lib/seo";
import { STORE, STORE_ADDRESS_LINE, STORE_GAMES, STORE_HOURS_BY_DAY, STORE_HOURS_TEXT, STORE_MAPS_EMBED_URL, STORE_MAPS_URL, STORE_PHOTOS, STORE_WHATSAPP_URL } from "@/lib/store";

// Lote 281 (G851, E340): texto do Designer para o Google. O horário vem de STORE_HOURS_TEXT,
// com a primeira letra em maiúscula. Sem data, preço ou frete; até 155 caracteres. O og e o
// twitter repetem os campos do layout (type, locale, siteName, card), como a home no #387.
const LOJA_TITLE = "Loja TCG em Goiânia: Pokémon e One Piece";
const LOJA_SHARE_TITLE = `${LOJA_TITLE} | Collecta`;
const LOJA_DESCRIPTION = `Loja física de TCG em Goiânia, no Setor Oeste (Galeria Badra). Compre no site e retire grátis. ${STORE_HOURS_TEXT.charAt(0).toUpperCase()}${STORE_HOURS_TEXT.slice(1)}.`;

export const metadata: Metadata = {
  title: LOJA_TITLE,
  description: LOJA_DESCRIPTION,
  alternates: { canonical: "/loja" },
  openGraph: {
    title: LOJA_SHARE_TITLE,
    description: LOJA_DESCRIPTION,
    url: "/loja",
    type: "website",
    siteName: "Collecta",
    locale: "pt_BR",
    images: [STORE_PHOTOS[0].src],
  },
  twitter: {
    card: "summary_large_image",
    title: LOJA_SHARE_TITLE,
    description: LOJA_DESCRIPTION,
    images: [STORE_PHOTOS[0].src],
  },
};

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="sticker rounded-[14px] bg-surface p-6 sm:p-7 [--sh:6px]">
      <h2 className="font-display text-2xl font-bold leading-tight text-white">{title}</h2>
      <div className="mt-3 space-y-3 text-sm leading-relaxed text-[#c9c9d1]">{children}</div>
    </section>
  );
}

// G1064: o aviso de 31/12 e 01/01 e a frase do horário (openEveryDay) seguem a data do servidor,
// então a página é refeita a cada 60 s, como a home e a /sobre.
export const revalidate = 60;

export default function LojaPage() {
  return (
    <Container narrow className="py-9">
      <TrackPageEvent event="view_store" />
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "Collecta", path: "/" },
          { name: "Loja física em Goiânia" },
        ])}
      />
      <SectionHead
        title="Loja de cartas TCG em Goiânia"
        eyebrow="COLLECTA · GALERIA BADRA · SETOR OESTE"
        size="md"
        heading="h1"
      />

      <div className="grid gap-4 lg:grid-cols-[1.1fr_.9fr] lg:items-start">
        <div className="grid gap-4">
          <StorePickupCard initial={showGiftPickup()} />
          <Panel title="Onde fica">
            <address className="not-italic">
              <p className="text-white">{STORE_ADDRESS_LINE}</p>
              <p className="mt-1">Dentro da Galeria Badra, Loja 03, no Setor Oeste.</p>
            </address>
            <div className="flex flex-wrap gap-3 pt-1">
              <TrackedLink
                href={STORE_MAPS_URL}
                track={{ kind: "directions", origin: "loja" }}
                className="arcade-press sticker rounded-[10px] bg-brand px-4 py-2.5 font-pixel text-[9px] text-white [--sh:4px]"
              >
                COMO CHEGAR
              </TrackedLink>
              <WhatsAppLink
                href={STORE_WHATSAPP_URL}
                origin="loja"
                className="arcade-press sticker rounded-[10px] bg-brand-soft px-4 py-2.5 font-pixel text-[9px] text-outline [--sh:4px]"
              >
                WHATSAPP
              </WhatsAppLink>
              <TrackedLink
                href={STORE.instagram}
                track={{ kind: "social", network: "instagram", origin: "loja" }}
                className="arcade-press sticker rounded-[10px] bg-royal px-4 py-2.5 font-pixel text-[9px] text-white [--sh:4px]"
              >
                INSTAGRAM
              </TrackedLink>
            </div>
          </Panel>

          <Panel title="Horário de funcionamento">
            <table className="w-full text-sm">
              <tbody>
                {STORE_HOURS_BY_DAY.map(({ day, opens, closes }) => (
                  <tr key={day} className="border-b border-outline/60 last:border-0">
                    <th scope="row" className="py-1.5 text-left font-normal text-[#c9c9d1]">{day}</th>
                    <td className="py-1.5 text-right font-pixel text-[9px] text-white">
                      {opens} – {closes}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p>
              <OpenEveryDay initial={openEveryDay()}>Aberta todos os dias. </OpenEveryDay>Telefone e WhatsApp: {STORE.phone}.
            </p>
            <ChristmasClosedNote initial={showChristmasClosed()} pickup={pickupBeforeChristmas()} newYear={newYearClosedNote()} className="font-bold text-white" />
          </Panel>

          <Panel title="Torneios toda semana">
            <p>
              A loja recebe torneios de card games toda semana: torneios com premiação, torneios gratuitos e encontros
              4fun, para jogar por diversão. Fora dos dias de torneio, as mesas ficam livres para jogar.
            </p>
            <div className="flex flex-wrap gap-3 pt-1">
              <Link href="/torneios" className="arcade-press sticker rounded-[10px] bg-royal px-4 py-2.5 font-pixel text-[9px] text-white [--sh:4px]">
                VER TORNEIOS
              </Link>
            </div>
          </Panel>

          <Panel title="O que você encontra">
            <p>
              Singles conferidas carta por carta, produto selado lacrado (boosters, booster boxes, decks e bundles) e
              acessórios como sleeves, deckboxes, toploaders e playmats de {STORE_GAMES}.
            </p>
            <p>
              Compramos cartas e coleções, e a loja tem mesas para jogar. Pedidos feitos no site podem ser retirados
              na loja sem frete.
            </p>
            <div className="flex flex-wrap gap-3 pt-1">
              <Link href="/singles" className="arcade-press sticker rounded-[10px] bg-royal px-4 py-2.5 font-pixel text-[9px] text-white [--sh:4px]">
                VER SINGLES
              </Link>
              <Link href="/selado" className="arcade-press sticker rounded-[10px] bg-royal px-4 py-2.5 font-pixel text-[9px] text-white [--sh:4px]">
                VER SELADOS
              </Link>
              <Link href="/acessorios" className="arcade-press sticker rounded-[10px] bg-royal px-4 py-2.5 font-pixel text-[9px] text-white [--sh:4px]">
                ACESSORIOS
              </Link>
            </div>
          </Panel>
        </div>

        <div className="grid gap-4">
          <div className="sticker overflow-hidden rounded-[14px] bg-outline [--sh:6px]">
            <iframe
              title="Mapa da Collecta TCG na Galeria Badra, Goiânia"
              src={STORE_MAPS_EMBED_URL}
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              className="block aspect-[4/3] w-full border-0"
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            {STORE_PHOTOS.map((photo) => (
              <Image
                unoptimized
                key={photo.src}
                src={photo.src}
                alt={photo.alt}
                width={photo.width}
                height={photo.height}
                className="sticker aspect-[4/5] w-full rounded-[10px] object-cover [--sh:4px]"
              />
            ))}
          </div>
          <p className="font-pixel text-[7px] leading-relaxed text-faint">
            PROJETO DA LOJA. FOTOS REAIS EM BREVE.
          </p>
        </div>
      </div>
    </Container>
  );
}
