import Link from "next/link";
import Container from "@/components/ui/Container";
import { pixelText } from "@/lib/format";
import type { EventLine } from "@/lib/events";

/**
 * A faixa "PRÓXIMO TORNEIO" no alto do início, acima do carrossel: o torneio marcado do quadro de
 * /torneios e o chip VER HORÁRIO. A faixa inteira leva a /torneios. Some sozinha no dia seguinte
 * ao torneio, porque o início se refaz a cada 60 s e lê a mesma lista.
 */
export default function NextEventBar({ event }: { event: EventLine & { count?: number } }) {
  // Com dois jogos no mesmo dia ("One Piece e Pokémon") a linha única não cabe ao lado do chip até
  // ~460 px: o jogo desce para a linha de baixo até 640 px.
  const two = (event.count ?? 1) > 1;
  return (
    <Link href="/torneios" className="block border-b-4 border-outline bg-surface">
      <Container className="flex min-h-14 items-center justify-between gap-3 py-2">
        <span className="min-w-0">
          <span className="block font-pixel text-[9px] leading-4 text-brand-soft">{pixelText("Próximo torneio")}</span>
          {/* Numa linha só a partir de 380 px (640 px com dois jogos); abaixo disso, o jogo desce para a
              linha de baixo, sem o ponto solto no fim da primeira. */}
          <span
            className={`mt-1 block text-[14px] font-bold leading-snug text-white ${two ? "sm:whitespace-nowrap" : "min-[380px]:whitespace-nowrap"}`}
          >
            {event.when}
            <span className={two ? "hidden sm:inline" : "hidden min-[380px]:inline"}> · </span>
            <br className={two ? "sm:hidden" : "min-[380px]:hidden"} />
            {event.name}
          </span>
        </span>
        <span className="arcade-press sticker flex min-h-11 shrink-0 items-center rounded-[10px] bg-brand px-3 py-2.5 font-pixel text-[9px] text-white [--sh:4px]">
          {pixelText("Ver horário")} ›
        </span>
      </Container>
    </Link>
  );
}
