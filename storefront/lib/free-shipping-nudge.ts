// Lote 256: o empurrão para o frete grátis fora da caixa do carrinho. A barra do aviso de
// adicionado, a do resumo do checkout e a faixa "Complete com" do carrinho. Tudo parte da
// mesma conta do carrinho (cartBarFreeShipping): preço no Pix, mínimo do servidor
// (freeShippingMinBRL), ">=" como o servidor (earnsFreeShipping). Nada aqui muda preço,
// mínimo ou regra; nenhum valor fixo de mínimo.
import { cartBarFreeShipping } from "@/lib/free-shipping";
import type { NameTie } from "@/lib/types";

/** O que a barra mostra. `pct` é a mesma conta da barra do carrinho (FreeShippingProgress). */
export type NudgeBar =
  | { kind: "free" }
  | { kind: "missing"; amount: string; missingCents: number; pct: number };

/**
 * A barra do aviso, do carrinho e do checkout. Null quando o servidor não tem mínimo, ou
 * quando o carrinho troca o "Faltam" pelo aviso do envelope (`envelope`, showsEnvelopeNote):
 * a barra nova diz o mesmo que a do carrinho, nunca outra coisa.
 */
export function nudgeBar(minBRL: number, pixCents: number, envelope: boolean): NudgeBar | null {
  const line = cartBarFreeShipping(minBRL, pixCents, envelope);
  if (!line) {
    return null;
  }
  if (line.kind === "free") {
    return { kind: "free" };
  }
  const minCents = Math.round(minBRL * 100);
  return {
    kind: "missing",
    amount: line.amount,
    missingCents: minCents - pixCents,
    pct: Math.max(0, Math.min(100, Math.round((pixCents / minCents) * 100))),
  };
}

/**
 * Se o aviso de adicionado leva a barra do frete grátis nesta página. No /carrinho, não: a
 * barra fixa do carrinho já diz o mesmo, e a frase apareceria duas vezes na mesma tela
 * (QA, lote 256, a 360 e 390). Nas outras páginas, sim.
 */
export function toastShowsNudge(pathname: string | null | undefined): boolean {
  return !/^\/carrinho\/?$/.test(pathname ?? "");
}

/** Uma carta avulsa que a faixa pode sugerir. Só o que a faixa usa, para a página ir leve. */
export interface SuggestCard {
  slug: string;
  sku: string;
  game: string;
  gameLabel: string;
  name: string;
  set: string;
  number: string;
  variant?: string;
  condition: string;
  language?: string;
  price: number;
  cardPrice?: number;
  qty: number;
  grade?: string;
  imageURL?: string;
  soldOut?: boolean;
  /** G1110: o desempate do nome limpo, para o alt da foto. */
  nameTie?: NameTie;
}

/** O jogo do carrinho: o que soma mais valor no Pix (empate: ordem alfabética). Null sem jogo. */
export function cartGame(
  lines: { sku: string; price: number; qty: number }[],
  gameBySku: Record<string, string>,
): string | null {
  const value = new Map<string, number>();
  for (const l of lines) {
    const game = gameBySku[l.sku];
    if (game) {
      value.set(game, (value.get(game) ?? 0) + l.price * l.qty);
    }
  }
  let best: string | null = null;
  for (const [game, cents] of value) {
    const top = best === null ? -1 : value.get(best)!;
    if (cents > top || (cents === top && best !== null && game < best)) {
      best = game;
    }
  }
  return best;
}

export const COMPLETE_MIN = 4;
export const COMPLETE_MAX = 6;

/**
 * As cartas da faixa "Complete com": avulsas com estoque, sem nota (as graduadas têm a sua
 * vitrine), fora do carrinho, do jogo do carrinho. G798: primeiro as que liberam o frete com
 * um toque (preço no Pix >= falta), da mais barata para cima; se não chegam a 4, completa com
 * as que custam menos que a falta, da mais perto para baixo. No máximo 6. Sem jogo no
 * carrinho (só acessório, por exemplo), vale o mesmo, entre todos os jogos.
 */
export function completeWith(
  cards: SuggestCard[],
  lines: { sku: string; slug: string; price: number; qty: number }[],
  gameBySku: Record<string, string>,
  missingCents: number,
): SuggestCard[] {
  if (missingCents <= 0) {
    return [];
  }
  const game = cartGame(lines, gameBySku);
  const inCart = new Set(lines.flatMap((l) => [l.sku, l.slug]));
  const ok = cards.filter(
    (c) =>
      c.qty > 0 &&
      !c.soldOut &&
      !c.grade &&
      c.price > 0 &&
      !inCart.has(c.sku) &&
      !inCart.has(c.slug) &&
      (game === null || c.game === game),
  );
  const frees = ok
    .filter((c) => c.price >= missingCents)
    .sort((a, b) => a.price - b.price || a.slug.localeCompare(b.slug));
  const under = ok
    .filter((c) => c.price < missingCents)
    .sort((a, b) => b.price - a.price || a.slug.localeCompare(b.slug));
  const picked = frees.slice(0, COMPLETE_MAX);
  if (picked.length < COMPLETE_MIN) {
    picked.push(...under.slice(0, COMPLETE_MIN - picked.length));
  }
  return picked;
}

/**
 * A faixa do carrinho, a mesma conta para a faixa e para o "Ver cartas" da barra fixa (G799).
 * `missingCents` é o que falta no Pix, null quando o frete já é grátis ou o servidor não tem
 * mínimo. G800: some quando falta mais que o próprio carrinho no Pix (carrinho de R$ 55,90
 * com R$ 244,10 faltando): a carta sugerida custaria mais que o carrinho. O "Faltam" fica.
 */
export function cartCompleteWith(
  cards: SuggestCard[],
  lines: { sku: string; slug: string; price: number; qty: number }[],
  gameBySku: Record<string, string>,
  missingCents: number | null,
  cartPixCents: number,
): SuggestCard[] {
  if (missingCents === null || missingCents <= 0 || missingCents > cartPixCents) {
    return [];
  }
  return completeWith(cards, lines, gameBySku, missingCents);
}

/** Onde a barra aparece, para o evento: carrinho, aviso de adicionado ou checkout. */
export type BarPlace = "cart" | "toast" | "checkout";

/** "missing_brl" do evento: o que falta em reais, 0 quando já é grátis. */
export function missingBRL(bar: NudgeBar): number {
  return bar.kind === "missing" ? bar.missingCents / 100 : 0;
}

/**
 * O frete grátis acabou de ser liberado por um toque de quem compra: o total no Pix passou
 * de abaixo para o mínimo ou acima. Não conta a entrada do carrinho guardado ao abrir a
 * página (de 0 para o total, sem toque): `touched` diz se houve toque nesta mudança, ou se o
 * total de antes já não era zero (um + ou um - no carrinho).
 */
export function crossedFreeShipping(minBRL: number, before: number, after: number, touched: boolean): boolean {
  if (minBRL <= 0) {
    return false;
  }
  const min = Math.round(minBRL * 100);
  return before < min && after >= min && (touched || before > 0);
}

/** O jogo de cada sku que pode estar no carrinho: avulsas, selados e seus kits. */
export function gameIndex(
  singles: { sku: string; game: string }[],
  sealed: { sku: string; game: string; kits?: { sku: string }[] }[],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const s of singles) {
    out[s.sku] = s.game;
  }
  for (const s of sealed) {
    out[s.sku] = s.game;
    for (const k of s.kits ?? []) {
      out[k.sku] = s.game;
    }
  }
  return out;
}

/**
 * As candidatas que a página do carrinho manda ao navegador, para a página ir leve: avulsas
 * com estoque e sem nota. Até o mínimo (o que falta nunca passa dele), uma por real inteiro
 * em cada jogo: a mais cara daquele real (G805). Assim a 1ª carta da faixa ainda libera o
 * frete e custa menos de R$ 1 acima da que a lista inteira daria (G798); com a mais barata
 * do real, a diferença chegava a R$ 15. Mais as 4 mais baratas de cada jogo acima do mínimo
 * (para completar a faixa quando nenhuma abaixo do mínimo libera o frete). Sem mínimo no
 * servidor, nenhuma.
 */
export function suggestPool(singles: SuggestCard[], minBRL: number): SuggestCard[] {
  if (minBRL <= 0) {
    return [];
  }
  const min = Math.round(minBRL * 100);
  const byPrice = (a: SuggestCard, b: SuggestCard) => a.price - b.price || a.slug.localeCompare(b.slug);
  const sorted = singles.filter((c) => c.qty > 0 && !c.soldOut && !c.grade && c.price > 0).sort(byPrice);
  const perReal = new Map<string, SuggestCard>();
  const above = new Map<string, number>();
  const top: SuggestCard[] = [];
  for (const c of sorted) {
    if (c.price < min) {
      const key = `${c.game}:${Math.floor(c.price / 100)}`;
      const kept = perReal.get(key);
      if (!kept || c.price > kept.price) {
        perReal.set(key, c);
      }
      continue;
    }
    const n = above.get(c.game) ?? 0;
    if (n < COMPLETE_MIN) {
      above.set(c.game, n + 1);
      top.push(c);
    }
  }
  const out = [...[...perReal.values()].sort(byPrice), ...top];
  return out.map(({ slug, sku, game, gameLabel, name, set, number, variant, condition, language, price, cardPrice, qty, imageURL, nameTie }) => ({
    slug,
    sku,
    game,
    gameLabel,
    name,
    set,
    number,
    ...(variant ? { variant } : {}),
    condition,
    ...(language ? { language } : {}),
    price,
    ...(cardPrice !== undefined ? { cardPrice } : {}),
    qty,
    ...(imageURL ? { imageURL } : {}),
    ...(nameTie ? { nameTie } : {}),
  }));
}
