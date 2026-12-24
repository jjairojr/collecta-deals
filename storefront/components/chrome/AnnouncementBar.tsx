import Container from "@/components/ui/Container";
import { pixelText } from "@/lib/format";
import { freeShippingBarNote } from "@/lib/free-shipping";
import { HANDLING_LABEL } from "@/lib/store";

const NOTES = [
  "A LOJA DE CARTAS MAIS RÁPIDA DO BRASIL",
  "CARTA ORIGINAL E CONFERIDA",
  // Lote 272: o prazo de postagem de verdade, o mesmo de /frete (antes prometia envio em 1 dia).
  `POSTAGEM EM ATÉ ${HANDLING_LABEL.toUpperCase()}`,
  // "+18.400 CARTAS NO ESTOQUE",
];

function NoteRow({ notes, hidden }: { notes: string[]; hidden?: boolean }) {
  return (
    <span
      aria-hidden={hidden}
      className="flex shrink-0 items-center gap-5 pr-5 font-pixel text-[9px] leading-none"
    >
      {notes.map((n) => (
        <span key={n} className="flex items-center gap-2 whitespace-nowrap">
          <span
            className="inline-block h-2 w-2 rounded-full bg-brand-soft animate-blink"
            aria-hidden
          />
          {pixelText(n)}
        </span>
      ))}
    </span>
  );
}

// `extra` are the phrases from the dashboard's "Vitrine" screen that are live
// today; they lead the bar. The free shipping line only shows when the backend
// reports the rule (freeShippingMinBRL), so the bar never promises what the
// checkout does not give.
export default function AnnouncementBar({
  extra = [],
  freeShippingMinBRL = 0,
}: {
  extra?: string[];
  freeShippingMinBRL?: number;
}) {
  const notes = [
    ...extra,
    ...(freeShippingMinBRL > 0 ? [freeShippingBarNote(freeShippingMinBRL)] : []),
    ...NOTES,
  ];
  return (
    <div className="overflow-hidden border-b-4 border-outline bg-royal py-2 text-brand-soft">
      <div className="flex w-max animate-marquee sm:hidden">
        <NoteRow notes={notes} />
        <NoteRow notes={notes} hidden />
      </div>
      <Container className="hidden items-center gap-5 sm:flex">
        <span className="flex min-w-0 items-center gap-x-5 overflow-hidden whitespace-nowrap font-pixel text-[9px] leading-none">
          <span className="flex min-w-0 items-center gap-2">
            <span
              className="inline-block h-2 w-2 shrink-0 rounded-full bg-brand-soft animate-blink"
              aria-hidden
            />
            <span className="truncate">{pixelText(notes[0])}</span>
          </span>
          {/* Cada frase visível encolhe e corta com "…": com 3 frases longas do painel,
              nenhuma some nem corta no meio da palavra (QA do #347). */}
          <span className="hidden min-w-0 truncate lg:block">{pixelText(notes[1])}</span>
          <span className="hidden min-w-0 truncate xl:block">{pixelText(notes[2])}</span>
        </span>
        <span className="ml-auto hidden shrink-0 whitespace-nowrap font-pixel text-[9px] leading-none text-white sm:block">
          P1 · CONVIDADO
        </span>
      </Container>
    </div>
  );
}
