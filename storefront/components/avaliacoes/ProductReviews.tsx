import { StarRow } from "@/components/avaliacoes/Stars";
import { averageText, countText, reviewDate, roundStars, type ProductReviews } from "@/lib/avaliacoes";

// Lote 257 (B4): as estrelas de um produto, só com avaliação real dele. Quem chama
// passa null sem avaliação, e nem a linha nem a seção aparecem.

export const PRODUCT_REVIEWS_ID = "avaliacoes-produto";

/** A linha logo embaixo do título: estrelas, a média e o total, levando à seção. */
export function ProductRatingLink({ reviews }: { reviews: ProductReviews | null }) {
  if (!reviews) {
    return null;
  }
  const avg = averageText(reviews.media);
  return (
    <a
      href={`#${PRODUCT_REVIEWS_ID}`}
      aria-label={`Nota ${avg} de 5, ${countText(reviews.total)}. Ver avaliações`}
      className="mt-1 inline-flex items-center gap-2 self-start py-2 text-sm text-white"
    >
      <StarRow value={roundStars(reviews.media)} size={16} />
      <strong>{avg}</strong>
      <span className="text-muted">({reviews.total})</span>
    </a>
  );
}

/** A seção do fim da página: média, total e uma linha por avaliação, sem comentário. */
export function ProductReviewsSection({
  reviews,
  card,
  className = "",
}: {
  reviews: ProductReviews | null;
  /** Carta e slab: "a carta"; selado e acessório: "o produto". */
  card: boolean;
  className?: string;
}) {
  if (!reviews) {
    return null;
  }
  return (
    <section
      id={PRODUCT_REVIEWS_ID}
      aria-labelledby={`${PRODUCT_REVIEWS_ID}-titulo`}
      className={`sticker scroll-mt-24 rounded-[14px] bg-surface p-6 sm:p-7 [--sh:6px] ${className}`}
    >
      <h2 id={`${PRODUCT_REVIEWS_ID}-titulo`} className="font-pixel text-[10px] text-brand">
        AVALIACOES DESTE PRODUTO
      </h2>
      <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-white">
        <span className="font-display text-[40px] font-bold leading-none">{averageText(reviews.media)}</span>
        <StarRow value={roundStars(reviews.media)} size={20} />
        <span className="text-sm text-muted">{countText(reviews.total)}</span>
      </p>
      <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[#c9c9d1]">
        Nota de quem comprou e recebeu este produto na Collecta, para a pergunta “{card ? "a carta" : "o produto"} chegou
        como no anúncio?”
      </p>
      {reviews.recentes.length > 0 && (
        <ul className="mt-4 divide-y-2 divide-outline border-t-2 border-outline">
          {reviews.recentes.map((r, i) => (
            <li key={`${r.em}-${i}`} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-3 text-sm text-muted">
              <StarRow value={r.nota} size={16} />
              <span className="sr-only">Nota {r.nota} de 5</span>
              <span aria-hidden="true">·</span>
              <strong className="text-white">{r.nomeExibido}</strong>
              <span aria-hidden="true">·</span>
              <span>{reviewDate(r.em)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
