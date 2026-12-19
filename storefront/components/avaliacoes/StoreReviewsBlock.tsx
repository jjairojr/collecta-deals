import Link from "next/link";
import { StarRow } from "@/components/avaliacoes/Stars";
import {
  averageText,
  countText,
  FAIXAS,
  linkDoCartao,
  reviewDate,
  roundStars,
  type StoreReview,
  type StoreReviews,
} from "@/lib/avaliacoes";

// Lote 257 (B3): "O que dizem os clientes", na home e em /sobre. Só com avaliação real:
// quem chama passa null quando não há nenhuma, e nada aparece, nem o título.

function Summary({ reviews }: { reviews: StoreReviews }) {
  return (
    <div className="sticker rounded-[14px] bg-royal p-5 text-white [--sh:5px] sm:p-6">
      <div className="font-pixel text-[9px] text-brand-soft">NOTA DA LOJA</div>
      <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="font-display text-[48px] font-bold leading-none">{averageText(reviews.media)}</span>
        <StarRow value={roundStars(reviews.media)} size={22} empty="#fdc4e5" />
      </p>
      <p className="mt-2 text-sm font-bold">de 5 · {countText(reviews.total)}</p>
      <p className="mt-3 text-sm leading-relaxed text-[#dfe8f7]">
        Só quem recebeu um pedido do site pode avaliar. A loja não esconde nota baixa.
      </p>
    </div>
  );
}

// Classes de exibição por faixa de tela (celular, tablet, computador), escritas por inteiro para
// o Tailwind achar.
const MOSTRA = [
  ["inline-flex", "hidden"],
  ["sm:inline-flex", "sm:hidden"],
  ["lg:inline-flex", "lg:hidden"],
] as const;

/** Classes para mostrar um link só nas faixas marcadas; null quando não aparece em nenhuma. */
function exibicao(mostra: boolean[]): string | null {
  if (!mostra.some(Boolean)) {
    return null;
  }
  return mostra
    .map((m, i) => (i > 0 && m === mostra[i - 1] ? "" : MOSTRA[i][m ? 0 : 1]))
    .filter(Boolean)
    .join(" ");
}

// Link para o texto inteiro em /sobre (44 px de toque). self-start: no cartão (coluna flex),
// a área de toque fica do tamanho do texto, não da largura toda.
function VerInteira({ texto, nome, classes }: { texto: string; nome: string; classes: string }) {
  return (
    <Link
      href="/sobre#avaliacoes"
      className={`mt-1 ${classes} min-h-11 items-center self-start text-sm text-brand-soft underline underline-offset-4`}
    >
      {texto}
      <span className="sr-only"> de {nome}</span>
    </Link>
  );
}

// G791 e G792: na home (compacto), o comentário mostra até 6 linhas e a resposta da loja até 4.
// Quando um deles passa disso, um link leva ao texto inteiro em /sobre: no máximo 1 link por
// cartão, e o do comentário ganha. Em /sobre, os dois aparecem inteiros, sem corte e sem link.
// A quebra muda com a largura do cartão, então a conta é feita para cada faixa de tela e o link
// só aparece nas faixas em que o texto passa do limite.
function ReviewCard({
  review,
  className,
  compacto = false,
}: {
  review: StoreReview;
  className: string;
  compacto?: boolean;
}) {
  const links = compacto ? FAIXAS.map((f) => linkDoCartao(review, f)) : [];
  const linkAvaliacao = exibicao(links.map((l) => l === "avaliacao"));
  const linkResposta = exibicao(links.map((l) => l === "resposta"));
  return (
    // G793: relative prende os textos sr-only (absolutos) no cartão. Sem ele, na faixa do
    // celular, eles escapam do recorte da rolagem e a página alarga para o lado.
    <article className={`sticker relative flex flex-col rounded-[14px] p-5 [--sh:5px] ${className}`}>
      <p className="flex items-center gap-2">
        <StarRow value={review.nota} size={18} />
        <span className="sr-only">Nota {review.nota} de 5</span>
      </p>
      {review.comentario ? (
        <p
          className={`mt-3${compacto ? " line-clamp-6" : ""} text-[15px] leading-relaxed whitespace-pre-line text-white [overflow-wrap:anywhere]`}
        >
          {review.comentario}
        </p>
      ) : (
        <p className="mt-3 text-sm text-faint italic">Deu a nota sem comentário.</p>
      )}
      {linkAvaliacao && <VerInteira texto="Ver avaliação inteira" nome={review.nomeExibido} classes={linkAvaliacao} />}
      {review.resposta && (
        <div className="mt-4 border-l-4 border-brand pl-3">
          <div className="font-pixel text-[8px] text-brand">RESPOSTA DA COLLECTA</div>
          <p
            className={`mt-1 text-sm leading-relaxed whitespace-pre-line text-[#c9c9d1] [overflow-wrap:anywhere]${compacto ? " line-clamp-4" : ""}`}
          >
            {review.resposta.texto}
          </p>
          {linkResposta && (
            <VerInteira texto="Ver resposta inteira" nome={review.nomeExibido} classes={linkResposta} />
          )}
        </div>
      )}
      <p className="mt-auto pt-4 text-xs text-muted">
        <strong className="text-white">{review.nomeExibido}</strong>
        {review.cidade ? ` · ${review.cidade}` : ""} · {reviewDate(review.em)}
      </p>
    </article>
  );
}

/** Home: resumo na largura toda e os cartões numa faixa no celular. No computador, uma linha só:
 *  com 0 ou 1 cartão, nota e cartão em 2 colunas; com 2 ou mais, nota e os 2 mais recentes em 3,
 *  e um link para ver o resto em /sobre quando sobra cartão (design.md, "Lote 257 B, grade da home"). */
export function HomeReviews({ reviews }: { reviews: StoreReviews | null }) {
  if (!reviews) {
    return null;
  }
  const desktopGrid = reviews.recentes.length <= 1 ? "lg:grid-cols-2" : "lg:grid-cols-3";
  return (
    <section aria-labelledby="avaliacoes-titulo" className="pt-10">
      <div className="mb-6">
        <div className="mb-2 font-pixel text-[10px] text-brand">AVALIACOES DE QUEM COMPROU</div>
        <h2 id="avaliacoes-titulo" className="font-display text-3xl font-bold leading-none text-white sm:text-[38px]">
          O que dizem os clientes
        </h2>
      </div>
      <div className={`lg:grid ${desktopGrid} lg:gap-5`}>
        <Summary reviews={reviews} />
        <ul role="list" className="-mr-5 mt-4 flex snap-x snap-mandatory gap-3 overflow-x-auto pr-5 pb-3 sm:-mr-7 sm:pr-7 [scrollbar-width:none] lg:contents [&::-webkit-scrollbar]:hidden">
          {reviews.recentes.map((r, i) => (
            <li key={`${r.em}-${i}`} className={`flex w-[82%] shrink-0 snap-start lg:w-auto${i >= 2 ? " lg:hidden" : ""}`}>
              <ReviewCard review={r} className="w-full bg-surface" compacto />
            </li>
          ))}
        </ul>
      </div>
      {reviews.recentes.length >= 3 && (
        <Link
          href="/sobre#avaliacoes"
          className="mt-4 hidden min-h-11 items-center text-sm text-brand-soft underline underline-offset-4 lg:inline-flex"
        >
          Ver mais avaliações
        </Link>
      )}
    </section>
  );
}

/** /sobre: no mesmo sticker dos outros blocos, resumo e cartões um embaixo do outro. */
export function AboutReviews({ reviews }: { reviews: StoreReviews | null }) {
  if (!reviews) {
    return null;
  }
  return (
    <section id="avaliacoes" className="sticker scroll-mt-24 rounded-[14px] bg-surface p-6 sm:p-7 [--sh:6px]">
      <div className="font-pixel text-[9px] text-brand">AVALIACOES DE QUEM COMPROU</div>
      <h2 className="mt-2 font-display text-2xl font-bold leading-tight text-white">O que dizem os clientes</h2>
      <div className="mt-4 grid gap-4">
        <Summary reviews={reviews} />
        {reviews.recentes.map((r, i) => (
          <ReviewCard key={`${r.em}-${i}`} review={r} className="bg-ink" />
        ))}
      </div>
    </section>
  );
}
