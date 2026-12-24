import Link from "next/link";
import Container from "@/components/ui/Container";
import TrackedLink from "@/components/chrome/TrackedLink";
import WhatsAppLink from "@/components/chrome/WhatsAppLink";
import ChristmasClosedNote from "@/components/chrome/ChristmasClosedNote";
import { pickupBeforeChristmas, showChristmasClosed, showNewYearClosed } from "@/lib/christmas";
import { STORE, STORE_ADDRESS_LINE, STORE_HOURS_TEXT, STORE_MAPS_URL, storeWhatsAppDigits } from "@/lib/store";

export default function Footer() {
  const whatsappHref = `https://wa.me/${storeWhatsAppDigits()}`;

  return (
    <footer className="mt-16 border-t-[6px] border-outline bg-brand">
      <Container className="flex flex-col items-start gap-6 py-10 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <span className="font-display logo-shadow text-3xl leading-none text-white">
            COLLECTA
          </span>
          <p className="mt-3 max-w-xs text-sm leading-relaxed text-white">
            Loja de cartas TCG em Goiânia. Singles e selados conferidos carta por
            carta, envio para todo o Brasil.
          </p>
          <address className="mt-3 max-w-xs text-sm not-italic leading-relaxed text-white">
            <TrackedLink
              href={STORE_MAPS_URL}
              track={{ kind: "directions", origin: "footer" }}
              className="underline-offset-4 hover:underline"
            >
              {STORE_ADDRESS_LINE}
            </TrackedLink>
            <br />
            Horário: {STORE_HOURS_TEXT} · {STORE.phone}
            <ChristmasClosedNote initial={showChristmasClosed()} pickup={pickupBeforeChristmas()} newYear={showNewYearClosed()} className="mt-1 font-bold" />
          </address>
        </div>
        <nav className="flex max-w-md flex-wrap items-center gap-x-7 gap-y-1">
          <Link
            href="/loja"
            className="inline-block py-1.5 text-sm font-bold text-white underline-offset-4 hover:underline"
          >
            Loja física
          </Link>
          <Link
            href="/torneios"
            className="inline-block py-1.5 text-sm font-bold text-white underline-offset-4 hover:underline"
          >
            Torneios
          </Link>
          <Link
            href="/singles"
            className="inline-block py-1.5 text-sm font-bold text-white underline-offset-4 hover:underline"
          >
            Singles
          </Link>
          <Link
            href="/selado"
            className="inline-block py-1.5 text-sm font-bold text-white underline-offset-4 hover:underline"
          >
            Produto selado
          </Link>
          <Link
            href="/cartinhas-pokemon"
            className="inline-block py-1.5 text-sm font-bold text-white underline-offset-4 hover:underline"
          >
            Cartinhas Pokémon
          </Link>
          <Link
            href="/pokemon-tcg"
            className="inline-block py-1.5 text-sm font-bold text-white underline-offset-4 hover:underline"
          >
            Pokémon TCG
          </Link>
          <Link
            href="/one-piece-card-game"
            className="inline-block py-1.5 text-sm font-bold text-white underline-offset-4 hover:underline"
          >
            One Piece Card Game
          </Link>
          <Link
            href="/riftbound"
            className="inline-block py-1.5 text-sm font-bold text-white underline-offset-4 hover:underline"
          >
            Riftbound
          </Link>
          <Link
            href="/guia"
            className="inline-block py-1.5 text-sm font-bold text-white underline-offset-4 hover:underline"
          >
            Guias
          </Link>
          <Link
            href="/acessorios"
            className="inline-block py-1.5 text-sm font-bold text-white underline-offset-4 hover:underline"
          >
            Acessórios
          </Link>
          <Link
            href="/politica-de-devolucao"
            className="inline-block py-1.5 text-sm font-bold text-white underline-offset-4 hover:underline"
          >
            Devoluções
          </Link>
          <Link
            href="/frete"
            className="inline-block py-1.5 text-sm font-bold text-white underline-offset-4 hover:underline"
          >
            Frete e entrega
          </Link>
          <Link
            href="/termos"
            className="inline-block py-1.5 text-sm font-bold text-white underline-offset-4 hover:underline"
          >
            Termos
          </Link>
          <Link
            href="/privacidade"
            className="inline-block py-1.5 text-sm font-bold text-white underline-offset-4 hover:underline"
          >
            Privacidade
          </Link>
          <Link
            href="/sobre"
            className="inline-block py-1.5 text-sm font-bold text-white underline-offset-4 hover:underline"
          >
            Sobre
          </Link>
          <TrackedLink
            href={STORE.instagram}
            track={{ kind: "social", network: "instagram", origin: "footer" }}
            className="inline-block py-1.5 text-sm font-bold text-white underline-offset-4 hover:underline"
          >
            Instagram {STORE.instagramHandle}
          </TrackedLink>
          <WhatsAppLink
            href={whatsappHref}
            origin="footer"
            className="inline-block py-1.5 text-sm font-bold text-white underline-offset-4 hover:underline"
          >
            Fale no WhatsApp
          </WhatsAppLink>
        </nav>
      </Container>
      <div className="border-t-[3px] border-outline py-4 text-center font-pixel text-[8px] text-outline">
        © 2026 COLLECTA · GAME OVER? NUNCA. CONTINUE (9)
      </div>
    </footer>
  );
}
