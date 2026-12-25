import type { Metadata } from "next";
import Link from "next/link";
import TrackedLink from "@/components/chrome/TrackedLink";
import WhatsAppLink from "@/components/chrome/WhatsAppLink";
import { OpenEveryDay } from "@/components/chrome/ChristmasClosedNote";
import JsonLd from "@/components/seo/JsonLd";
import Container from "@/components/ui/Container";
import DocSection from "@/components/ui/DocSection";
import EventList from "@/components/ui/EventList";
import FaqSection from "@/components/ui/FaqSection";
import SectionHead from "@/components/ui/SectionHead";
import { CategoryIntro } from "@/components/singles/CategoryExtras";
import { eventLines, eventWhatsAppText, fixedDaysSentence, nextDated, type EventLine } from "@/lib/events";
import { openEveryDay } from "@/lib/christmas";
import { breadcrumbJsonLd, type FaqItem } from "@/lib/seo";
import { STORE, STORE_ADDRESS_LINE, STORE_HOURS_TEXT, STORE_MAPS_URL } from "@/lib/store";
import { playTablesAnswer, torneiosDescription } from "@/lib/torneios";
import { whatsappURL } from "@/lib/whatsapp";

// O evento com data some sozinho no dia seguinte: a página se refaz ao menos de hora em hora.
export const revalidate = 3600;

// G1095: a descrição segue a data (lib/torneios.ts), por causa de 31/12 e 01/01.
export function generateMetadata(): Metadata {
  return {
    title: "Torneios de TCG em Goiânia: semanais, com premiação e gratuitos",
    description: torneiosDescription(),
    alternates: { canonical: "/torneios" },
  };
}

const faq = (fixedDays: string | null, next: EventLine | null): FaqItem[] => [
  {
    q: "Onde tem torneio de TCG em Goiânia?",
    a: `Na Collecta TCG, na ${STORE_ADDRESS_LINE}. A loja recebe torneios de card games toda semana, com opções com premiação, gratuitas e 4fun.`,
  },
  {
    q: "Os torneios da Collecta são pagos?",
    a: "Há os dois tipos. A loja faz torneios com premiação, cuja inscrição é informada na agenda de cada evento, e também torneios gratuitos e encontros 4fun.",
  },
  {
    q: "O que é um torneio 4fun?",
    a: "É um encontro para jogar por diversão, sem pressão de resultado. Serve para testar deck, conhecer outros jogadores e aprender o jogo.",
  },
  {
    q: "Posso participar sendo iniciante?",
    a: "Sim. Os torneios gratuitos e os 4fun são a porta de entrada para quem está começando.",
  },
  {
    q: "Como fico sabendo dos próximos torneios?",
    a:
      fixedDays ??
      `${next ? "Os confirmados ficam no alto desta página. " : ""}A agenda da semana sai no Instagram ${STORE.instagramHandle} e pelo WhatsApp da loja, ${STORE.phone}.`,
  },
  {
    q: "Dá para jogar na loja fora dos dias de torneio?",
    a: playTablesAnswer(),
  },
];

const chip = "arcade-press sticker rounded-[10px] px-4 py-2.5 font-pixel text-[9px] [--sh:4px]";

export default function TorneiosPage() {
  const events = eventLines();
  // Só promete dia fixo quando há evento de toda semana na lista; sem nenhum, o texto é o geral.
  const fixedDays = fixedDaysSentence(events, STORE.instagramHandle);
  // O torneio marcado sobe os botões e entra na mensagem pronta; com dia fixo, a página fica como era.
  const next = fixedDays ? null : nextDated(events);
  const buttons = (
    <div className="mt-5 flex flex-wrap gap-3">
      <WhatsAppLink
        href={whatsappURL(eventWhatsAppText(next))}
        origin="torneios"
        className={`${chip} flex min-h-11 items-center bg-brand text-white`}
      >
        PERGUNTAR NO WHATSAPP
      </WhatsAppLink>
      <TrackedLink
        href={STORE.instagram}
        track={{ kind: "social", network: "instagram", origin: "torneios" }}
        className={`${chip} bg-royal text-white`}
      >
        INSTAGRAM {STORE.instagramHandle.toUpperCase()}
      </TrackedLink>
      <TrackedLink
        href={STORE_MAPS_URL}
        track={{ kind: "directions", origin: "torneios" }}
        className={`${chip} bg-brand-soft text-outline`}
      >
        COMO CHEGAR
      </TrackedLink>
    </div>
  );
  return (
    <>
      <JsonLd data={breadcrumbJsonLd([{ name: "Collecta", path: "/" }, { name: "Torneios" }])} />
      <Container narrow className="py-9">
        <SectionHead
          title="Torneios de TCG em Goiânia"
          eyebrow="TODA SEMANA NA COLLECTA"
          size="md"
          heading="h1"
        />
        {fixedDays ? (
          <>
            <CategoryIntro>
              Torneio e encontro toda semana, na loja em Goiânia. Para confirmar vaga e valor, chame no WhatsApp.
            </CategoryIntro>
            <EventList lines={events} />
          </>
        ) : (
          <>
            {events.length > 0 && <EventList lines={events} />}
            {next && buttons}
            <CategoryIntro>
              A Collecta é loja e ponto de encontro de card games em Goiânia. Toda semana tem torneio na loja: torneios
              com premiação, torneios gratuitos e encontros 4fun, para quem quer jogar por diversão. Fica na Galeria
              Badra, Setor Oeste, com mesas para jogar
              <OpenEveryDay initial={openEveryDay()}> todos os dias</OpenEveryDay> ({STORE_HOURS_TEXT}).
            </CategoryIntro>
          </>
        )}
        {/* Com torneio marcado, os botões sobem para logo abaixo do quadro (no celular, o WhatsApp
            fica na primeira tela); sem ele, ou com os de toda semana, ficam depois do texto da loja. */}
        {!next && buttons}

        <div className="mt-8 grid gap-4 sm:grid-cols-3">
          <DocSection title="Com premiação">
            <p>Torneios competitivos, com prêmios para os melhores colocados.</p>
            <p>Para quem quer testar o deck valendo e subir de nível.</p>
          </DocSection>
          <DocSection title="Gratuitos">
            <p>Torneios sem taxa de inscrição: é só chegar com o deck e jogar.</p>
            <p>Boa entrada para quem nunca jogou um torneio.</p>
          </DocSection>
          <DocSection title="4fun">
            <p>Encontros para jogar por diversão, sem pressão de resultado.</p>
            <p>Bom para testar listas, conhecer a galera e aprender o jogo.</p>
          </DocSection>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <DocSection title="Como participar">
            <p>
              {fixedDays ??
                (next
                  ? `O próximo torneio está no quadro do alto desta página. Os seguintes saem no Instagram ${STORE.instagramHandle}. Dúvida sobre vaga ou deck? Chame no WhatsApp.`
                  : `A agenda de cada semana, com jogo, dia e horário, sai no Instagram ${STORE.instagramHandle} e pelo WhatsApp da loja. Chame no WhatsApp para saber do próximo.`)}
            </p>
            <p>Leve o seu deck. Sleeves, deck box e cartas avulsas para fechar a lista você encontra na própria loja.</p>
          </DocSection>
          <DocSection title="Onde fica">
            <p className="text-white">{STORE_ADDRESS_LINE}</p>
            <p>
              Horário: {STORE_HOURS_TEXT}. Veja mapa e fotos na página da{" "}
              <Link href="/loja" className="text-brand-soft underline-offset-4 hover:underline">
                loja física
              </Link>
              .
            </p>
          </DocSection>
        </div>

        <FaqSection items={faq(fixedDays, next)} />

        <p className="mt-8 flex flex-wrap gap-x-4 gap-y-2 text-sm text-muted">
          {[
            { href: "/pokemon-tcg", label: "Pokémon TCG" },
            { href: "/one-piece-card-game", label: "One Piece Card Game" },
            { href: "/riftbound", label: "Riftbound" },
            { href: "/acessorios", label: "Acessórios" },
            { href: "/guia", label: "Guias para começar" },
          ].map((l) => (
            <Link key={l.href} href={l.href} className="text-brand-soft underline-offset-4 hover:underline">
              {l.label}
            </Link>
          ))}
        </p>
      </Container>
    </>
  );
}
