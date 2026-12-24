import type { Metadata } from "next";
import Link from "next/link";
import { AboutReviews } from "@/components/avaliacoes/StoreReviewsBlock";
import ChristmasClosedNote from "@/components/chrome/ChristmasClosedNote";
import Container from "@/components/ui/Container";
import Section from "@/components/ui/DocSection";
import SectionHead from "@/components/ui/SectionHead";
import { loadStoreReviews } from "@/lib/avaliacoes-server";
import { pickupBeforeChristmas, showChristmasClosed } from "@/lib/christmas";
import { STORE, STORE_ADDRESS_LINE, STORE_GAMES, STORE_HOURS_TEXT } from "@/lib/store";
import { TRUST_FACTS } from "@/lib/trust";

export const metadata: Metadata = {
  title: "Sobre a Collecta",
  description: `A Collecta é uma loja de cartas TCG em ${STORE.city}: Pokémon, One Piece, Riftbound e mais, com loja física e envio para todo o Brasil.`,
  alternates: { canonical: "/sobre" },
};

// Lote 257: as avaliações entram com a vitrine, guardadas por 60 s.
export const revalidate = 60;

export default async function SobrePage() {
  const reviews = await loadStoreReviews();
  return (
    <Container narrow className="py-9">
      <SectionHead title="Sobre a Collecta" eyebrow="LOJA DE CARTAS TCG" size="md" heading="h1" />
      <div className="grid gap-4">
        <Section title="Quem somos">
          <p>
            A Collecta é uma loja de trading card games de {STORE.city}. Vendemos cartas avulsas, booster boxes, ETBs e
            acessórios de {STORE_GAMES}, para jogadores e colecionadores de todo o Brasil.
          </p>
          <p>
            Toda carta é original e conferida à mão quando entra no estoque e de novo antes do envio, com a condição
            descrita no anúncio.
          </p>
        </Section>
        {/* Lote 267 (G818): as frases do carrinho (TRUST_FACTS) e os dados da loja (STORE). */}
        <Section title="Compra segura">
          <ul className="grid gap-2">
            <li>
              <Fact text={TRUST_FACTS.payment} />
            </li>
            <li>
              <Fact text={TRUST_FACTS.shipping} />
            </li>
            <li>
              <Fact text={TRUST_FACTS.returns} />{" "}
              <Link href="/politica-de-devolucao" className="text-brand-soft underline-offset-4 hover:underline">
                Ver política de devolução
              </Link>
              .
            </li>
            <li>
              <strong className="text-white">Loja física em {STORE.city}</strong> e empresa registrada, CNPJ {STORE.cnpj}.
            </li>
          </ul>
        </Section>
        <AboutReviews reviews={reviews} />
        <Section title="Loja física">
          <p>
            {STORE_ADDRESS_LINE}. Horário: {STORE_HOURS_TEXT}.{" "}
            <Link href="/loja" className="text-brand-soft underline-offset-4 hover:underline">
              Ver mapa e fotos
            </Link>
            .
          </p>
          <ChristmasClosedNote initial={showChristmasClosed()} pickup={pickupBeforeChristmas()} className="font-bold" />
        </Section>
        <Section title="Dados da empresa">
          <p>
            {STORE.legalName}, CNPJ {STORE.cnpj}. Contato: WhatsApp {STORE.phone}, e-mail {STORE.email}, Instagram{" "}
            {STORE.instagramHandle}.
          </p>
        </Section>
      </div>
    </Container>
  );
}

/** A frase com o começo, até a primeira vírgula, em destaque. */
function Fact({ text }: { text: string }) {
  const cut = text.indexOf(", ");
  return (
    <>
      <strong className="text-white">{text.slice(0, cut)}</strong>
      {text.slice(cut)}
    </>
  );
}
