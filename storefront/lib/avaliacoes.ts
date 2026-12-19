// Lote 257: avaliações de quem comprou e recebeu. Só formato e textos: nada aqui
// chama o servidor, para o formulário (no navegador) e as páginas usarem igual.
// Regra 10: nada de avaliação de exemplo. Sem avaliação real, nada aparece.

/** Uma avaliação como o site mostra (GET /api/storefront/avaliacoes). */
export interface StoreReview {
  nota: number;
  comentario?: string;
  nomeExibido: string;
  cidade?: string;
  em: string;
  resposta?: { texto: string; em: string };
}

/** A nota da loja: média, total e as mais recentes visíveis. */
export interface StoreReviews {
  media: number;
  total: number;
  recentes: StoreReview[];
}

/** A nota de um produto (GET /api/storefront/avaliacoes/produto?sku=). */
export interface ProductReviews {
  media: number;
  total: number;
  recentes: { nota: number; nomeExibido: string; em: string }[];
}

/** Um item do pedido no formulário (GET /api/storefront/avaliar/{token}). */
export interface ReviewItem {
  linha: number;
  nome: string;
  meta?: string;
  tipo?: string;
  qtd: number;
  imagem?: string;
}

export interface ReviewForm {
  pedido: number;
  itens: ReviewItem[];
  nomeExibido: string;
  cidade?: string;
}

/** O que o site mostra no máximo: a API já manda só 5. */
export const LATEST = 5;
export const COMMENT_MAX = 1000;
/** O mesmo teto do servidor (8 KB): o corpo maior nem sai do site. */
export const REVIEW_MAX_BYTES = 8 * 1024;

export const STAR_LABELS = ["Muito ruim", "Ruim", "Regular", "Boa", "Excelente"] as const;

/** O token do link: 32 letras hexadecimais (128 bits), como o servidor gera. */
export function isReviewToken(t: string): boolean {
  return /^[a-f0-9]{32}$/.test(t);
}

/** "4 de 5, Boa": o nome de cada estrela para o leitor de tela. */
export function starLabel(n: number): string {
  return `${n} de 5, ${STAR_LABELS[n - 1]}`;
}

/** Fecha a frase depois do nome sem ponto duplo: "Maria S." fica como está, "Maria" ganha ponto. */
export function nameSentenceEnd(nome: string): string {
  const n = nome.trimEnd();
  return /[.!?…]$/.test(n) ? n : `${n}.`;
}

/** "5 de 5 · Excelente", embaixo das estrelas da loja. */
export function starText(n: number): string {
  return `${n} de 5 · ${STAR_LABELS[n - 1]}`;
}

/** A média sempre com vírgula e uma casa: 4,6. */
export function averageText(media: number): string {
  return (Math.round(media * 10) / 10).toFixed(1).replace(".", ",");
}

/** "1 avaliação", "37 avaliações". */
export function countText(total: number): string {
  return total === 1 ? "1 avaliação" : `${total} avaliações`;
}

/** As estrelas cheias de uma média: a estrela inteira mais próxima, de 0 a 5. */
export function roundStars(media: number): number {
  return Math.min(5, Math.max(0, Math.round(media)));
}

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

function spParts(iso: string): { y: string; m: number; d: string } | null {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) {
    return null;
  }
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { y: get("year"), m: Number(get("month")), d: get("day") };
}

// Lote 257 B, G791 e G792: no cartão da home, o comentário mostra até 6 linhas e a resposta da
// loja até 4.
export const COMENTARIO_LINHAS = 6;
export const RESPOSTA_LINHAS = 4;

/** Faixas de tela da home: celular (< 640), tablet (sm, 640 a 1023) e computador (lg, 1024+). */
export const FAIXAS = ["celular", "tablet", "computador"] as const;
export type Faixa = (typeof FAIXAS)[number];

// Letras por linha no cartão mais estreito de cada faixa, medidas no lab em 19/12 com a quebra
// real do navegador (calib791): celular a 320, tablet a 640 e computador a 1024. O divisor seguro
// medido foi 22/21 (comentário/resposta) a 320, 56/58 a 640 e 32/33 a 1024; aqui vai com uns 5%
// de folga para baixo, para o link errar para o lado de aparecer. Essas contas são de texto
// comum; maiúscula é mais larga e pesa PESO_MAIUSCULA (G795).
export const LETRAS_POR_LINHA: Record<"comentario" | "resposta", Record<Faixa, number>> = {
  comentario: { celular: 21, tablet: 53, computador: 30 },
  resposta: { celular: 20, tablet: 55, computador: 31 },
};

// G795: texto TODO EM MAIÚSCULAS quebra antes. Cada maiúscula de palavra "gritada" vale 1,4
// letra: palavra sem minúscula e com 2 ou mais maiúsculas (ETB, PSA, ÓTIMA). A maiúscula do
// começo da frase e de nomes como WhatsApp e Pokémon vale 1, como na main, para não pôr link
// em texto comum que cabe (QA do #346). No lab (19/12, 320 a 1440): 0 cortado sem link.
export const PESO_MAIUSCULA = 1.4;

/** Tamanho do texto em "letras comuns": maiúscula de palavra gritada conta PESO_MAIUSCULA. */
export function tamanhoNaLinha(texto: string): number {
  let n = 0;
  for (const palavra of texto.split(/(\s+)/)) {
    let maiusculas = 0;
    let temMinuscula = false;
    for (const c of palavra) {
      if (c !== c.toLowerCase()) maiusculas++;
      else if (c !== c.toUpperCase()) temMinuscula = true;
    }
    n += palavra.length;
    if (maiusculas >= 2 && !temMinuscula) n += maiusculas * (PESO_MAIUSCULA - 1);
  }
  // Arredonda no décimo: 1,4 − 1 não é exato em ponto flutuante e não pode virar 1 linha a mais.
  return Math.round(n * 10) / 10;
}

/**
 * O texto passa de maxLinhas no cartão? Cada parágrafo (quebra de linha) conta pelo menos
 * 1 linha. Na dúvida, diz que passa, e o link para o texto inteiro aparece: melhor um link a
 * mais do que texto escondido sem saída.
 */
export function passaDeLinhas(texto: string, maxLinhas: number, letrasPorLinha: number): boolean {
  const linhas = texto
    .split("\n")
    .reduce((n, p) => n + Math.max(1, Math.ceil(tamanhoNaLinha(p.trim()) / letrasPorLinha)), 0);
  return linhas > maxLinhas;
}

/**
 * Qual link o cartão compacto da home mostra nessa faixa de tela: no máximo 1, e o do
 * comentário ganha do da resposta.
 */
export function linkDoCartao(
  review: { comentario?: string; resposta?: { texto: string } },
  faixa: Faixa,
): "avaliacao" | "resposta" | null {
  if (review.comentario && passaDeLinhas(review.comentario, COMENTARIO_LINHAS, LETRAS_POR_LINHA.comentario[faixa])) {
    return "avaliacao";
  }
  if (review.resposta && passaDeLinhas(review.resposta.texto, RESPOSTA_LINHAS, LETRAS_POR_LINHA.resposta[faixa])) {
    return "resposta";
  }
  return null;
}

/** "16 dez 2026", pela hora de Goiânia. */
export function reviewDate(iso: string): string {
  const p = spParts(iso);
  return p ? `${Number(p.d)} ${MONTHS[p.m - 1]} ${p.y}` : "";
}

/** "2026-12-16" para o JSON-LD. */
function isoDay(iso: string): string | undefined {
  const p = spParts(iso);
  return p ? `${p.y}-${String(p.m).padStart(2, "0")}-${p.d.padStart(2, "0")}` : undefined;
}

/** A pergunta de cada item: carta (e slab) ou produto (selado e acessório). Lote 257 C (G813):
 * "está", não "chegou", porque a /avaliar abre também para pedido enviado. */
export function itemQuestion(tipo: string | undefined): string {
  return tipo === "sealed" || tipo === "accessory"
    ? "O produto está como no anúncio?"
    : "A carta está como no anúncio?";
}

const text = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const stars = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 5;
const average = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 1 && v <= 5;

/**
 * A nota da loja, conferida. Sem avaliação (total 0) ou com resposta estranha: null,
 * e o bloco não aparece.
 */
export function cleanStoreReviews(data: unknown): StoreReviews | null {
  const d = data as Partial<StoreReviews> | null;
  if (!d || !Number.isInteger(d.total) || (d.total as number) < 1 || !average(d.media) || !Array.isArray(d.recentes)) {
    return null;
  }
  const recentes = d.recentes
    .filter((r) => r && stars(r.nota) && text(r.nomeExibido) && text(r.em) && reviewDate(r.em) !== "")
    .slice(0, LATEST)
    .map((r) => ({
      nota: r.nota,
      comentario: text(r.comentario) ? r.comentario : undefined,
      nomeExibido: r.nomeExibido,
      cidade: text(r.cidade) ? r.cidade : undefined,
      em: r.em,
      resposta: r.resposta && text(r.resposta.texto) ? { texto: r.resposta.texto, em: String(r.resposta.em ?? "") } : undefined,
    }));
  return { media: d.media, total: d.total as number, recentes };
}

/** A nota de um produto, conferida. Sem avaliação real dele: null, e nada aparece. */
export function cleanProductReviews(data: unknown): ProductReviews | null {
  const d = data as Partial<ProductReviews> | null;
  if (!d || !Number.isInteger(d.total) || (d.total as number) < 1 || !average(d.media) || !Array.isArray(d.recentes)) {
    return null;
  }
  const recentes = d.recentes
    .filter((r) => r && stars(r.nota) && text(r.nomeExibido) && text(r.em) && reviewDate(r.em) !== "")
    .slice(0, LATEST)
    .map((r) => ({ nota: r.nota, nomeExibido: r.nomeExibido, em: r.em }));
  return { media: d.media, total: d.total as number, recentes };
}

/**
 * Os campos de nota do Product no JSON-LD, só com avaliação real daquele produto.
 * Sem ela, nenhum campo. Nunca vai para Organization nem LocalBusiness.
 */
export function productRatingJsonLd(reviews: ProductReviews | null | undefined) {
  if (!reviews || reviews.total < 1) {
    return {};
  }
  return {
    aggregateRating: {
      "@type": "AggregateRating",
      ratingValue: Math.round(reviews.media * 10) / 10,
      reviewCount: reviews.total,
      bestRating: 5,
      worstRating: 1,
    },
    review: reviews.recentes.map((r) => ({
      "@type": "Review",
      reviewRating: { "@type": "Rating", ratingValue: r.nota, bestRating: 5, worstRating: 1 },
      author: { "@type": "Person", name: r.nomeExibido },
      datePublished: isoDay(r.em),
    })),
  };
}

/** O corpo do envio: a nota da loja, o comentário e só os itens com nota. */
export function reviewBody(nota: number, comentario: string, itens: Record<number, number>) {
  return {
    nota,
    comentario: comentario.trim(),
    itens: Object.entries(itens)
      .map(([linha, n]) => ({ linha: Number(linha), nota: n }))
      .filter((it) => Number.isInteger(it.linha) && it.linha >= 0 && stars(it.nota))
      .sort((a, b) => a.linha - b.linha),
  };
}

/** Onde aparece o erro do envio: embaixo das estrelas, do comentário ou do botão. */
export type SendErrorPlace = "stars" | "comment" | "button";

/**
 * O texto de cada resposta ruim do envio. null: a resposta é de outra tela (404, 409
 * e 403 trocam o cartão inteiro).
 */
export function sendErrorText(status: number, code: string | undefined): { place: SendErrorPlace; text: string } | null {
  if (status === 404 || status === 409 || status === 403) {
    return null;
  }
  if (status === 429) {
    return { place: "button", text: "Muitas tentativas. Espere alguns minutos e toque em ENVIAR de novo." };
  }
  switch (code) {
    case "nota_invalida":
      return { place: "stars", text: "Escolha de 1 a 5 estrelas para a loja." };
    case "comentario_com_link":
      return { place: "comment", text: "Tire o link do comentário para enviar." };
    case "comentario_longo":
    case "corpo_grande":
      return { place: "comment", text: "O comentário passou de 1.000 letras. Encurte um pouco." };
  }
  return { place: "button", text: "Não conseguimos enviar agora. Sua nota não se perdeu: toque em ENVIAR de novo." };
}

/** A tela de um link que não serve, pela resposta do servidor. */
export type DeadReason = "invalid" | "done" | "not_yet";

export function deadReason(status: number): DeadReason | null {
  return status === 404 ? "invalid" : status === 409 ? "done" : status === 403 ? "not_yet" : null;
}

/** O id de um pedido do site: 16 letras de a a f ou números. */
const ORDER_ID = /^[a-f0-9]{16}$/;

/**
 * Lote 257 C (G813): o selo do cartão de avaliar. O servidor libera também o pedido
 * enviado há 7 dias, que pode não ter chegado: o selo não diz ENTREGUE.
 */
export function reviewEyebrow(pedido: number): string {
  return `PEDIDO #${pedido} · AVALIAR`;
}

/** O link de AVALIAR MEU PEDIDO leva o pedido junto, para a tela de avaliar voltar a ele. */
export function reviewLink(path: string, orderId: string): string {
  return ORDER_ID.test(orderId) ? `${path}?pedido=${orderId}` : path;
}

/**
 * Para onde vai VER MEU PEDIDO na tela de avaliar. Primeiro o ?pedido= do link (só no
 * formato de id), depois a página do pedido de onde a pessoa veio, senão a lista da
 * conta. Sem pedido conhecido, o botão fala no plural.
 */
export function orderLink(
  search: string,
  referrer: string,
  origin: string,
): { href: string; label: "VER MEU PEDIDO" | "VER MEUS PEDIDOS" } {
  const pedido = new URLSearchParams(search).get("pedido") ?? "";
  if (ORDER_ID.test(pedido)) {
    return { href: `/pedido/${pedido}`, label: "VER MEU PEDIDO" };
  }
  try {
    const from = new URL(referrer);
    if (from.origin === origin && /^\/pedido\/[a-f0-9]{16}$/.test(from.pathname)) {
      return { href: from.pathname, label: "VER MEU PEDIDO" };
    }
  } catch {
    // sem referrer: segue para a lista
  }
  return { href: "/conta/pedidos", label: "VER MEUS PEDIDOS" };
}
